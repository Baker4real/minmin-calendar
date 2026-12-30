import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { withStandin, defaultRecords } from './devtoolsStandin.mjs'
import { confirmRuntimeProbe, fingerprintRuntimeSources } from './captureEvidence.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

export function verifySettingsSurface(counts, roomStatus) {
  if (counts.preferences !== 1 || counts.groups !== 3 || counts.density !== 1 || counts.invites !== 0) {
    throw new Error(`unexpected settings surface (${roomStatus}): ${JSON.stringify(counts)}`)
  }
}

export function verifyHomeSurface(home, roomStatus) {
  if (home.partnerInvites !== 0 || home.shareButtons !== 0) {
    throw new Error(`unexpected home share/invite surface (${roomStatus}): ${JSON.stringify(home)}`)
  }
  if (roomStatus === 'paired') {
    if (!home.roomPaired || home.pairMarks !== 1 || home.pairedTitles !== 1) {
      throw new Error(`paired mark missing: ${JSON.stringify(home)}`)
    }
    return
  }
  if (home.roomPaired || home.pairMarks !== 0) {
    throw new Error(`waiting mark leaked: ${JSON.stringify(home)}`)
  }
}

export function verifyMemoryEditorSurface(memoryEditor) {
  if (
    memoryEditor.textareas !== 0 ||
    memoryEditor.noteInputs !== 0 ||
    memoryEditor.steppers !== 1 ||
    memoryEditor.stepButtons !== 2 ||
    memoryEditor.count !== 1 ||
    memoryEditor.shareButtons !== 0
  ) {
    throw new Error(`unexpected memory editor surface: ${JSON.stringify(memoryEditor)}`)
  }
}

export function verifyPeriodEditorSurface(periodEditor) {
  if (
    periodEditor.textareas !== 0 ||
    periodEditor.shareButtons !== 0 ||
    periodEditor.statusOptions < 2
  ) {
    throw new Error(`unexpected period editor surface: ${JSON.stringify(periodEditor)}`)
  }
}

export function verifyBindSurface(bind) {
  if (
    bind.textareas !== 0 ||
    bind.shareButtons !== 0 ||
    bind.tabs !== 2
  ) {
    throw new Error(`unexpected bind surface: ${JSON.stringify(bind)}`)
  }
}

async function settingsSurface(h, roomStatus) {
  await h.goto('pages/settings/settings', { waitFor: data => data.roomCodeLoaded && data.roomStatus === roomStatus, settle: 0 })
  const page = await h.page()
  const counts = {
    preferences: (await page.$$('.settings-preferences')).length,
    groups: (await page.$$('.settings-preferences .settings-group')).length,
    density: (await page.$$('.settings-preferences .density-control')).length,
    invites: (await page.$$('.settings-share-invite, [open-type="share"]')).length
  }
  verifySettingsSurface(counts, roomStatus)
  return counts
}

async function main() {
  const args = { ws: 'ws://127.0.0.1:9420', out: path.join(ROOT, '.scratch', 'standin', 'aesthetic-runtime-proof', 'result.json') }
  for (let index = 2; index < process.argv.length; index += 2) args[process.argv[index].replace(/^--/, '')] = process.argv[index + 1]
  if (!args['runtime-proof']) throw new Error('--runtime-proof is required')
  args.out = path.resolve(args.out)
  const probe = JSON.parse(readFileSync(path.resolve(args['runtime-proof']), 'utf8'))
  const source = fingerprintRuntimeSources(ROOT)
  mkdirSync(path.dirname(args.out), { recursive: true })
  const baseRecords = defaultRecords('2026-11-27')
  const records = {
    ...baseRecords,
    memories: [...baseRecords.memories, { _id: 'standin-old-month', date: '2026-10-10', createdByMe: true }]
  }
  const confirmLoaded = async h => {
    const loaded = await h.evaluate(function () { return require('utils/__captureProbe.js') })
    return confirmRuntimeProbe(ROOT, probe, loaded)
  }
  const output = { schemaVersion: 2, ok: false, source, paired: null, waiting: null, unbound: null }

  {
    const { result } = await withStandin({
      ws: args.ws,
      outDir: path.join(path.dirname(args.out), 'paired'),
      scenario: { room: 'paired', records, latencyMs: 0 }
    }, async h => {
      const runtime = await confirmLoaded(h)
      await h.goto('pages/index/index', {
        waitFor: data => data.loading === false && data.hasLoadedHomeData === true && data.noRoom === false,
        settle: 0
      })
      let page = await h.page()
      const home = {
        roomPaired: (await page.data()).roomPaired,
        pairMarks: (await page.$$('.nav-pair-mark')).length,
        pairedTitles: (await page.$$('.nav-title-paired')).length,
        partnerInvites: (await page.$$('.partner-invite')).length,
        shareButtons: (await page.$$('[open-type="share"]')).length
      }
      await h.goto('pages/period/period', { waitFor: data => data.hasLoaded === true && data.memoryHasLoaded === true, settle: 0 })
      page = await h.page()
      const quietPeriodCards = (await page.$$('.month-card.quiet-card')).length
      await h.tapText('.segment-option', '欢乐时光', { settle: 0 })
      const totalMemories = (await page.data()).memoryCount
      const periodPanel = await page.$('.period-segment')
      if (!periodPanel || await periodPanel.style('display') !== 'none') throw new Error('inactive periods still occupy space')
      const mountedBefore = (await page.$$('.memory-segment .list-item')).length
      const headers = await page.$$('.memory-segment .month-header')
      const previous = (await page.data()).memoryGroups.at(-1)
      if (previous.expanded || previous.key !== '2026-10') throw new Error('expected folded October fixture')
      await headers.at(-1).tap()
      await h.until(async () => (await page.data()).memoryGroups.at(-1).expanded, 3000, 'October expanded')
      await h.until(async () => (await page.$$('.memory-segment .list-item')).length === totalMemories, 3000, 'rows rendered after October expansion')
      const mountedAfter = (await page.$$('.memory-segment .list-item')).length
      await h.tapText('.segment-option', '经期')
      const memoryPanel = await page.$('.memory-segment')
      if (!memoryPanel || await memoryPanel.style('display') !== 'none' || await periodPanel.style('display') === 'none') {
        throw new Error('only periods should be visible on return')
      }
      const settings = await settingsSurface(h, 'paired')
      await h.goto('pages/memory/edit/edit?date=2026-11-27', {
        waitFor: data => data.isEdit === false && data.count === 1,
        settle: 0
      })
      page = await h.page()
      const memoryEditor = {
        textareas: (await page.$$('textarea')).length,
        noteInputs: (await page.$$('.memory-note-input')).length,
        steppers: (await page.$$('.memory-count-stepper')).length,
        stepButtons: (await page.$$('.memory-count-btn')).length,
        count: (await page.data()).count,
        shareButtons: (await page.$$('[open-type="share"]')).length
      }
      await h.goto('pages/period/edit/edit?startDate=2026-11-27', {
        waitFor: data => data.isEdit === false && data.startDate === '2026-11-27',
        settle: 0
      })
      page = await h.page()
      const periodEditor = {
        textareas: (await page.$$('textarea')).length,
        shareButtons: (await page.$$('[open-type="share"]')).length,
        statusOptions: (await page.$$('.status-options .segment-option')).length
      }
      await confirmLoaded(h)
      return { runtime, home, quietPeriodCards, totalMemories, mountedBefore, mountedAfter, settings, memoryEditor, periodEditor }
    })
    output.paired = result
  }

  {
    const { result } = await withStandin({
      ws: args.ws,
      outDir: path.join(path.dirname(args.out), 'waiting'),
      scenario: { room: 'waiting', records, latencyMs: 0 }
    }, async h => {
      const runtime = await confirmLoaded(h)
      await h.goto('pages/index/index', {
        waitFor: data => data.loading === false && data.hasLoadedHomeData === true && data.noRoom === false,
        settle: 0
      })
      const page = await h.page()
      const home = {
        roomPaired: (await page.data()).roomPaired,
        pairMarks: (await page.$$('.nav-pair-mark')).length,
        partnerInvites: (await page.$$('.partner-invite')).length,
        shareButtons: (await page.$$('[open-type="share"]')).length
      }
      const settings = await settingsSurface(h, 'waiting')
      await confirmLoaded(h)
      return { runtime, roomPaired: home.roomPaired, pairMarks: home.pairMarks, home, settings }
    })
    output.waiting = result
  }

  {
    const { result } = await withStandin({
      ws: args.ws,
      outDir: path.join(path.dirname(args.out), 'unbound'),
      scenario: { room: 'none', records: { periods: [], memories: [] }, latencyMs: 0 }
    }, async h => {
      const runtime = await confirmLoaded(h)
      await h.goto('pages/bind/bind', {
        waitFor: data => data.revealed === true && data.bound === false,
        settle: 0
      })
      const page = await h.page()
      const bind = {
        textareas: (await page.$$('textarea')).length,
        shareButtons: (await page.$$('[open-type="share"]')).length,
        tabs: (await page.$$('.tab-bar .tab')).length
      }
      await confirmLoaded(h)
      return { runtime, bind }
    })
    output.unbound = result
  }

  try {
    const { paired, waiting, unbound } = output
    verifyHomeSurface(paired.home, 'paired')
    verifyHomeSurface(waiting.home, 'waiting')
    if (paired.quietPeriodCards < 1) throw new Error('period month cards missing')
    if (!(paired.mountedBefore < paired.totalMemories && paired.mountedAfter === paired.totalMemories)) throw new Error('lazy rows did not retain the default month and mount the first expansion')
    verifyMemoryEditorSurface(paired.memoryEditor)
    verifyPeriodEditorSurface(paired.periodEditor)
    verifyBindSurface(unbound.bind)
    output.ok = true
  } catch (error) {
    output.ok = false
    output.error = error.message
    writeFileSync(args.out, JSON.stringify(output, null, 2))
    throw error
  }
  writeFileSync(args.out, JSON.stringify(output, null, 2))
  console.log(JSON.stringify(output))
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error.message); process.exit(1) })
}
