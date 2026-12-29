// Offline layout replay. Native scrolling and keyboard motion still need WeChat.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createMiniProgram } = require('../helpers/miniProgram')
const { readRaw } = require('../sourceFiles')
const {
  readBrandWxml, checkTextContrast, buildProofDocument, compileProofCss, loadJimp, loadProofWxss, rpxToPx, withProofBrowser
} = require('./jadePageProof.cjs')
const { evaluateWxmlExpression, renderWxmlAttribute, wxmlOpeningTags } = require('../wxmlTemplate')

const root = path.resolve(__dirname, '../..')
const out = path.join(root, '.scratch', 'memory-letter')
const route = 'pages/memory/edit/edit'
const css = loadProofWxss(['app.wxss', route + '.wxss'])
const expanded = readBrandWxml(route + '.wxml')
const form = expanded.match(/<view class="page safe-top[\s\S]*?(?=<view [^>]*class="sheet-host )/)[0]
const calls = wxmlOpeningTags(readRaw(route + '.wxml') + readRaw('pages/shared/form-controls.wxml'))

function render(data) {
  const props = name => {
    const call = calls.find(node => node.attrs.is === name)
    return evaluateWxmlExpression(call.attrs.data.slice(1, -1), data)
  }
  // The navbar and date field have distinct template scopes.
  const [nav, content] = form.split('<view class="content"')
  const header = renderWxmlAttribute(nav, {
    pageHidden: false, ...data, ...props('sharedNavbar'), showPairMark: false, syncStatusMounted: false,
    syncStatusPhase: '', syncStatusText: '', refreshing: false
  })
  const wxs = readRaw('pages/shared/form-controls.wxml').match(/<wxs module="letter">([\s\S]*?)<\/wxs>/)[1]
  const module = { exports: {} }
  new Function('module', wxs)(module)
  const letter = renderWxmlAttribute(content, {
    actionsHidden: false, count: 1, ...data, ...props('sharedDateField'), ...props('sharedRecordDelete'), ...props('sharedRecordActions'),
    letter: module.exports
  })
  return header + '<view class="content"' + letter + '</view>'
}

function measure({ isEdit, count, expectedTitle, expectedSequence }) {
  function prune(parent) {
    let taken = false
    for (const node of Array.from(parent.children)) {
      const branch = ['wx:if', 'wx:elif', 'wx:else'].find(key => node.hasAttribute(key))
      if (branch) {
        if (branch === 'wx:if') taken = false
        if (taken || (branch !== 'wx:else' && ['', '0', 'false'].includes(node.getAttribute(branch)))) {
          node.remove()
          continue
        }
        taken = true
      }
      prune(node)
    }
  }
  prune(document.body)
  const el = selector => document.querySelector(selector)
  const bounds = selector => el(selector).getBoundingClientRect()
  const check = (ok, reason) => { if (!ok) throw Error(reason) }

  check(document.querySelectorAll('textarea, input').length === 0, 'memory edit must render zero free-text inputs')
  check(!el('.record-author') && !el('.memory-note-meta') && !el('.note-count'), 'retired author/note chrome must not render')
  scrollTo(0, 0)
  check(document.documentElement.scrollWidth <= innerWidth, 'clipped horizontal content')

  const title = el('.nav-title-text')
  check(title.textContent === expectedTitle, `wrong title: ${title.textContent} != ${expectedTitle}`)
  check(title.getClientRects().length === 1 && bounds('.nav-title-text').bottom <= bounds('.nav-bar').bottom, 'wrapped navbar title at ' + innerWidth)

  const date = bounds('.memory-date-letter')
  check(date.height > innerWidth * 0.21 && bounds('.brand-ribbon').width > innerWidth * 0.2, 'letter needs a large pair mark')
  const dateCopy = el('.memory-date-copy').innerText
  check(dateCopy.includes('2026') && dateCopy.includes('周五') && dateCopy.includes('6 月 12 日'), 'year, month/day, or weekday missing from date header')
  for (const selector of ['.brand-ribbon', '.memory-date-value', '.memory-date-action']) {
    const rect = bounds(selector)
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
    check(rect.width && hit?.closest('[bindtap=openMemoryDatePicker]'), 'missed date: ' + selector + ' at y=' + rect.y)
  }

  const threads = el('.memory-letter-threads')
  check(threads && threads.getAttribute('aria-hidden') === 'true', 'threads must stay aria-hidden')
  check(getComputedStyle(threads).pointerEvents === 'none', 'threads must not intercept pointer events')
  const footer = bounds('.memory-letter-threads')
  check(footer.width >= innerWidth - 1 && footer.height > innerWidth * 0.2, 'editor needs a full-width decorative ribbon below the structured field')

  const bar = bounds('.record-actions-fixed')
  check(Math.abs(innerHeight - bar.bottom) < 1, 'fixed save bar must anchor at viewport bottom')
  const saveButton = bounds('[bindtap=save]')
  check(document.elementFromPoint(innerWidth / 2, saveButton.y + saveButton.height / 2)?.closest('[bindtap=save]'), 'save unreachable')

  let bodyBounds
  if (!isEdit) {
    check(!el('.memory-sequence-section'), 'new mode must hide sequence notice')
    check(!el('[bindtap=delete]'), 'new mode must hide delete control')
    const section = el('.memory-count-section')
    check(Boolean(section), 'new mode must render count stepper section')
    bodyBounds = section.getBoundingClientRect()
    check(date.bottom < bodyBounds.top, 'date header overlaps count section')
    const dec = el('[bindtap=decreaseCount]')
    const inc = el('[bindtap=increaseCount]')
    const val = el('.memory-count-value')
    const hint = el('.memory-count-hint')
    check(Boolean(dec && inc && val && hint), 'stepper controls and hint must render')
    const decRect = dec.getBoundingClientRect()
    const incRect = inc.getBoundingClientRect()
    check(decRect.width >= 44 && decRect.height >= 44, `decrease button below 44px floor: ${decRect.width}x${decRect.height}`)
    check(incRect.width >= 44 && incRect.height >= 44, `increase button below 44px floor: ${incRect.width}x${incRect.height}`)
    check(dec.getAttribute('aria-disabled') === String(count <= 1), 'decrease aria-disabled mismatch')
    check(inc.getAttribute('aria-disabled') === String(count >= 9), 'increase aria-disabled mismatch')
    check(dec.classList.contains('disabled') === (count <= 1), 'decrease disabled class mismatch')
    check(inc.classList.contains('disabled') === (count >= 9), 'increase disabled class mismatch')
    check(val.textContent.trim() === `${count} 次`, `wrong count value: ${val.textContent}`)
    check(hint.textContent.trim() === '只记录日期与次数，不存文字内容', `wrong count hint: ${hint.textContent}`)
    if (count > 1) {
      check(document.elementFromPoint(decRect.x + decRect.width / 2, decRect.y + decRect.height / 2)?.closest('[bindtap=decreaseCount]'), 'decrease button unreachable')
    }
    if (count < 9) {
      check(document.elementFromPoint(incRect.x + incRect.width / 2, incRect.y + incRect.height / 2)?.closest('[bindtap=increaseCount]'), 'increase button unreachable')
    }
    check(footer.top > bodyBounds.bottom, 'count section overlaps decorative threads')
    check(footer.bottom < bar.top && footer.top > bounds('.nav-bar').bottom, 'footer behind save or header on first screen')
    const hitFooter = document.elementFromPoint(footer.x + footer.width / 2, footer.y + footer.height / 2)
    check(hitFooter !== threads, 'footer threads intercepted pointer hit')
    return {
      footer: Math.round(footer.top),
      dec: `${Math.round(decRect.width)}x${Math.round(decRect.height)}`,
      inc: `${Math.round(incRect.width)}x${Math.round(incRect.height)}`,
      bar: Math.round(bar.height)
    }
  }

  check(!el('.memory-count-section'), 'edit mode must hide count stepper')
  const seqSection = el('.memory-sequence-section')
  check(Boolean(seqSection), 'edit mode must render same-day sequence notice')
  bodyBounds = seqSection.getBoundingClientRect()
  check(date.bottom < bodyBounds.top, 'date header overlaps sequence notice')
  const seqValue = el('.memory-sequence-value')
  check(seqValue.textContent.trim() === expectedSequence, `wrong sequence notice: ${seqValue.textContent} != ${expectedSequence}`)
  check(footer.top > bodyBounds.bottom, 'sequence notice overlaps decorative threads')
  const delBtn = el('[bindtap=delete]')
  check(Boolean(delBtn), 'edit mode must render in-flow delete button')
  const delRect = delBtn.getBoundingClientRect()
  check(delRect.top >= footer.bottom - 1, 'delete button overlaps card footer')
  check(delRect.bottom <= bar.top, `edit mode delete button clipped behind fixed save bar at ${innerWidth}x${innerHeight}: ${delRect.bottom} > ${bar.top}`)
  check(document.elementFromPoint(delRect.x + delRect.width / 2, delRect.y + delRect.height / 2)?.closest('[bindtap=delete]'), 'delete button unreachable')
  return {
    footer: Math.round(footer.top),
    deleteBottom: Math.round(delRect.bottom),
    barTop: Math.round(bar.top)
  }
}

async function replay(browser, width, height) {
  const safeBottom = width >= 390 ? 34 : 0
  const windowInfo = { windowWidth: width, windowHeight: height, screenWidth: width, screenHeight: height,
    safeArea: { top: 44, bottom: height - safeBottom } }
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
  const app = createMiniProgram({ now: '2026-06-22T12:00:00+08:00', windowInfo, storage: { roomCode: 'ROOM01' } })
  try {
    // The shared platform fixture's capsule is positioned for 375px only.
    const capsule = app.wx.getMenuButtonBoundingClientRect()
    app.wx.getMenuButtonBoundingClientRect = () => ({ ...capsule, left: width - 10 - capsule.width, right: width - 10 })
    app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: 'ROOM01', status: 'waiting' } })
    app.cloud.when({ name: 'dataOp', data: { collection: 'periods', action: 'list' } }).reply({ code: 0, data: [] })
    app.cloud.when({ name: 'dataOp', data: { collection: 'memories', action: 'list' } }).reply({
      code: 0,
      data: [
        { _id: 'm1', date: '2026-06-12', createdByMe: true },
        { _id: 'm2', date: '2026-06-12', createdByMe: true }
      ]
    })
    const home = app.launch('/pages/index/index')
    await app.flush()
    assert.ok(home)

    const opacityMatch = /%3Cg opacity='([.\d]+)'%3E/.exec(css)
    assert.ok(opacityMatch, 'footer silk ribbon SVG declares group opacity')
    const ribbonOpacity = Number(opacityMatch[1])
    assert.ok(ribbonOpacity >= 0.3 && ribbonOpacity <= 0.4, `footer ribbon opacity ${ribbonOpacity} outside toned-down range 0.30-0.40`)
    const style = compileProofCss(css, width)
    const results = {}

    // New mode: count = 1, 3, 9
    app.wx.navigateTo({ url: '/' + route + '?date=2026-06-12' })
    await app.settle()
    const newEditor = app.currentPage
    for (const [name, targetCount] of [['new-1', 1], ['new-3', 3], ['new-9', 9]]) {
      while (newEditor.data.count < targetCount) await app.dispatch(newEditor, 'increaseCount')
      while (newEditor.data.count > targetCount) await app.dispatch(newEditor, 'decreaseCount')
      await app.settle()
      const html = rpxToPx(render(app.rendered(newEditor)), width)
      await page.setContent(buildProofDocument({
        resetCss: 'view{display:block}block{display:contents}',
        css: style,
        body: html
      }))
      results[name] = await page.evaluate(measure, {
        isEdit: false,
        count: targetCount,
        expectedTitle: '补记欢乐时光',
        expectedSequence: ''
      })
      if (targetCount === 3) {
        const ratios = []
        for (const selector of [
          '.memory-date-year',
          '.memory-date-value',
          '.memory-date-action',
          '.form-label',
          '.memory-count-value',
          '.memory-count-hint',
          '[bindtap=decreaseCount]',
          '[bindtap=increaseCount]',
          '[bindtap=save]'
        ]) {
          ratios.push(await checkTextContrast(page.locator(selector)))
        }
        results[name].minContrast = Math.min(...ratios)
        const Jimp = loadJimp()
        const { bitmap } = await Jimp.read(await page.locator('.memory-letter-threads').screenshot())
        const lit = []
        const lit40 = []
        let maxG = 0
        for (let y = 0; y < bitmap.height; y++) {
          const i = (y * bitmap.width + Math.floor(bitmap.width / 2)) * 4
          const g = bitmap.data[i + 1]
          if (g > maxG) maxG = g
          if (g > 35) lit.push(y)
          if (g > 40) lit40.push(y)
        }
        assert.ok(lit.length > bitmap.height * .32, `${width}px: middle of the weave only covers ${lit.length}/${bitmap.height}`)
        assert.ok(maxG >= 70 && maxG <= 92, `${width}px: toned-down ribbon peak green ${maxG} outside 70..92`)
        results[name].weave = `${lit.length}/${bitmap.height} (${(100 * lit.length / bitmap.height).toFixed(1)}%, >40:${lit40.length}/${bitmap.height}, maxG=${maxG})`
      }
      await page.screenshot({ path: path.join(out, name + '-' + width + '.png'), clip: { x: 0, y: 0, width, height } })
    }

    // Edit mode: same-day sequence notice + in-flow delete + fixed save on first screen
    app.wx.navigateTo({ url: '/' + route + '?id=m2&date=2026-06-12' })
    await app.settle()
    const editEditor = app.currentPage
    const editHtml = rpxToPx(render(app.rendered(editEditor)), width)
    await page.setContent(buildProofDocument({
      resetCss: 'view{display:block}block{display:contents}',
      css: style,
      body: editHtml
    }))
    results.edit = await page.evaluate(measure, {
      isEdit: true,
      count: 0,
      expectedTitle: '编辑欢乐时光',
      expectedSequence: '当天第 2\u00a0次'
    })
    const editRatios = []
    for (const selector of ['.memory-sequence-label', '.memory-sequence-value', '[bindtap=delete]']) {
      editRatios.push(await checkTextContrast(page.locator(selector)))
    }
    results.edit.minContrast = Math.min(...editRatios)
    await page.screenshot({ path: path.join(out, 'edit-' + width + '.png'), clip: { x: 0, y: 0, width, height } })

    console.log(width, height, results)
  } finally {
    app.teardown()
    await page.close()
  }
}

async function main() {
  fs.mkdirSync(out, { recursive: true })
  await withProofBrowser(async browser => {
    for (const [width, height] of [[320, 568], [375, 667], [390, 844], [430, 932]]) await replay(browser, width, height)
  })
}

main().catch(error => { console.error(error); process.exitCode = 1 })
