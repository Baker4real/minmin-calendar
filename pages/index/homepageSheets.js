const {
  createSheetLifecycle,
  sheetPageDecorator,
  decideSheetDragRelease,
  dismissSheetOnSystemBack
} = require('../../utils/sheetLifecycle')

const { drawMonthlyVinyl } = require('./monthlyVinyl')

function renderVinyl(page) {
  if (!page.data.monthlyRecap?.vinyl) return
  const { revision } = page.data.monthlyRecap
  // 关闭、替换和卸载在同一拍撤下小结。换房还可能早于下一次 onShow。
  const current = () => page.data.monthlyRecap?.revision === revision &&
    page.data.infoSheetPhase === 'open' && page.isCurrentRecapRoom()
  wx.nextTick(() => {
    if (!current()) return
    const fallback = () => page.setData({ 'monthlyRecap.vinyl': null })
    try {
      wx.createSelectorQuery().in(page).select('.vinyl-canvas').fields({ node: true, size: true }).exec(result => {
        if (!current()) return
        const surface = result?.[0]
        if (!surface?.node || !(surface.width > 0)) return fallback()
        try {
          drawMonthlyVinyl(surface, page._pageViewport.pixelRatio || 1, page.data.monthlyRecap.vinyl)
        } catch (error) {
          return fallback()
        }
        page.setData({ 'monthlyRecap.vinylReady': true })
      })
    } catch (error) {
      fallback()
    }
  })
}

function leaveSheet(page, lifecycle, extra) {
  lifecycle.leave(page, undefined, extra)
}

// 行顺序就是系统返回优先级。拖拽使用同一个 name，关闭按钮、拖拽与系统返回共用 close。
// 生命周期键只有固定后缀：<name>Visible / <name>Mounted / <name>Phase。
const CONFIRMATION_PRIVATE_CLEAR = {
  confirmationDateText: '',
  confirmationContent: ''
}

const CONFIRMATION_SHELL_CLEAR = {
  confirmationName: '',
  confirmationTitle: '',
  confirmationActions: [],
  confirmationHasDanger: false
}

const CONFIRMATION_CLEAR = {
  ...CONFIRMATION_SHELL_CLEAR,
  ...CONFIRMATION_PRIVATE_CLEAR
}

const registry = [
  {
    name: 'confirmation',
    clear: CONFIRMATION_CLEAR
  },
  {
    name: 'infoSheet',
    clear: { infoSheetMode: '', infoSheetName: '' },
    close(page, lifecycle, extra) {
      lifecycle.leave(page, () => {
        page.setData(this.clear)
      }, { ...page._predictionEmphasisPatch(), ...extra, monthlyRecap: null })
    }
  },
  { name: 'monthPicker', close: leaveSheet },
  {
    name: 'dayActions',
    clear: { daySheetMode: 'actions', dayDetailFade: false, selectedDateSubtitle: '', selectedDateIsFuture: false },
    close(page, lifecycle, extra) {
      lifecycle.leave(page, () => {
        page.setData(this.clear)
      }, { ...extra, selectedDayDetail: null })
    }
  }
].map(entry => ({
  ...entry,
  visibleKey: `${entry.name}Visible`,
  mountedKey: `${entry.name}Mounted`,
  phaseKey: `${entry.name}Phase`
}))

const decoratePage = sheetPageDecorator({
  mountedKeys: registry.map(entry => entry.mountedKey)
})

function decorate(page, patch) {
  const next = decoratePage(page, patch)
  if (next.pageObscured !== page.data.pageObscured) {
    if (next.pageObscured) Object.assign(next, page.releaseDateDial())
    else wx.nextTick(() => page.syncDateDial())
  }
  return next
}

function homepageSheetData() {
  const data = { pageObscured: false, sheetExitGuard: false, sheetDragClear: {}, ...CONFIRMATION_CLEAR }
  for (const entry of registry) {
    data[entry.visibleKey] = false
    data[entry.mountedKey] = false
    data[entry.phaseKey] = 'closed'
    data.sheetDragClear[entry.name] = { token: 0, action: '', sheet: entry.name }
  }
  return data
}

function homepageSheets(page) {
  if (!page._homepageSheets) {
    const sheets = registry.map(entry => ({
      ...entry,
      lifecycle: createSheetLifecycle({ ...entry, decorate })
    }))
    const find = name => sheets.find(entry => entry.name === name)
    let pendingConfirmation = null
    const settleConfirmation = value => {
      const resolve = pendingConfirmation
      pendingConfirmation = null
      if (resolve) resolve(value)
    }
    const finishConfirmation = (entry, value, extra = {}) => {
      if (!entry.lifecycle.isMounted(page)) {
        settleConfirmation(value)
        return
      }
      if (page.data[entry.phaseKey] === 'leaving') return
      entry.lifecycle.leave(page, () => {
        page.setData(CONFIRMATION_SHELL_CLEAR)
        settleConfirmation(value)
      }, { ...extra, ...CONFIRMATION_PRIVATE_CLEAR })
    }
    const isCovered = entry => {
      const index = sheets.indexOf(entry)
      return index > 0 && sheets.slice(0, index).some(upper => upper.lifecycle.isMounted(page))
    }
    const closeEntry = (entry, extra = {}) => {
      if (!entry) return
      if (entry.name === 'confirmation') return finishConfirmation(entry, null, extra)
      return entry.close(page, entry.lifecycle, extra)
    }
    const dragClearPatch = (entry, action) => {
      const current = page.data.sheetDragClear
      return {
        sheetDragClear: {
          ...current,
          [entry.name]: { token: current[entry.name].token + 1, action, sheet: entry.name }
        }
      }
    }
    page._homepageSheets = {
      dismiss({ all = false } = {}) {
        const patch = {}
        for (const entry of sheets) {
          if (!entry.lifecycle.isMounted(page)) continue
          if (all || entry.name === 'confirmation' || entry.name === 'dayActions' || (entry.name === 'infoSheet' && page.data.infoSheetMode === 'recap')) {
            Object.assign(patch, entry.lifecycle.dismissPatch(), entry.clear)
          }
        }
        if (Object.keys(patch).length || page.data.dayActionBusy) {
          page.setData(decoratePage(page, { ...patch, selectedDayDetail: null, monthlyRecap: null, dayActionBusy: false }))
        }
        settleConfirmation(null)
      },
      open(name, extra) {
        if (page.data.pageHidden) return
        find(name).lifecycle.open(page, extra)
        if (name === 'infoSheet') renderVinyl(page)
      },
      openConfirmation({ name, title, dateText = '', content, actions }) {
        if (page.data.pageHidden) return Promise.resolve(null)
        settleConfirmation(null)
        const entry = find('confirmation')
        return new Promise(resolve => {
          pendingConfirmation = resolve
          entry.lifecycle.open(page, {
            confirmationName: name,
            confirmationTitle: title,
            confirmationDateText: dateText,
            confirmationContent: content,
            confirmationActions: actions,
            confirmationHasDanger: Array.isArray(actions) && actions.some(action => action && action.kind === 'danger')
          })
        })
      },
      confirmationAction(id) {
        finishConfirmation(find('confirmation'), id === 'cancel' ? null : id)
      },
      cancelConfirmation() {
        finishConfirmation(find('confirmation'), null)
      },
      refreshVinyl() {
        renderVinyl(page)
      },
      isCovered(name) {
        const entry = find(name)
        return Boolean(entry && isCovered(entry))
      },
      close(name) {
        const entry = find(name)
        if (!entry || isCovered(entry)) return
        closeEntry(entry)
      },
      dragRelease(detail) {
        const entry = detail && find(detail.sheet)
        if (!entry || page.data[entry.phaseKey] !== 'open') return
        if (isCovered(entry)) {
          page.setData(dragClearPatch(entry, 'reset'))
          return
        }
        const action = decideSheetDragRelease(detail.displacement, detail.elapsed, detail.panelHeight, detail.velocity)
        const extra = dragClearPatch(entry, action)
        if (action === 'close') closeEntry(entry, extra)
        else page.setData(extra)
      },
      dragCancel(detail) {
        const entry = detail && find(detail.sheet)
        if (!entry || page.data[entry.phaseKey] !== 'open') return
        page.setData(dragClearPatch(entry, 'reset'))
      },
      systemBack() {
        dismissSheetOnSystemBack(page, {
          dismissTop() {
            const entry = sheets.find(sheet => page.data[sheet.mountedKey] && page.data[sheet.phaseKey] !== 'leaving')
            if (entry) closeEntry(entry)
          },
          isMounted: () => sheets.some(entry => entry.lifecycle.isMounted(page))
        })
      }
    }
  }
  return page._homepageSheets
}

module.exports = { homepageSheetData, homepageSheets }
