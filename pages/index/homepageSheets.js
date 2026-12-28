const { createSheetRegistry } = require('../../utils/sheetLifecycle')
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

// 行顺序就是系统返回与堆叠遮挡优先级。拖拽使用同一个 name，关闭按钮、拖拽与系统返回共用 close。
// 生命周期键只有固定后缀：<name>Visible / <name>Mounted / <name>Phase。
const homeRegistry = createSheetRegistry({
  dragClearMapKey: 'sheetDragClear',
  onObscuredChange(page, next) {
    if (next.pageObscured) Object.assign(next, page.releaseDateDial())
    else if (!page._unloaded && typeof wx !== 'undefined' && wx && typeof wx.nextTick === 'function') {
      wx.nextTick(() => page.syncDateDial())
    }
  },
  sheets: [
    {
      name: 'confirmation',
      kind: 'confirmation',
      clearPrivateOnLeave: true,
      canOpen: page => !page.data.pageHidden
    },
    {
      name: 'infoSheet',
      clear: { infoSheetMode: '', infoSheetName: '' },
      leaveExtra: (page, extra) => ({ ...page._predictionEmphasisPatch(), ...extra, monthlyRecap: null })
    },
    { name: 'monthPicker' },
    {
      name: 'dayActions',
      clear: { daySheetMode: 'actions', dayDetailFade: false, selectedDateSubtitle: '', selectedDateIsFuture: false },
      leaveExtra: (_, extra) => ({ ...extra, selectedDayDetail: null })
    }
  ]
})

function homepageSheetData() {
  return homeRegistry.initialData()
}

function homepageSheets(page) {
  if (!page._homepageSheets) {
    const controller = homeRegistry.forPage(page)
    page._homepageSheets = {
      dismiss({ all = false } = {}) {
        controller.dismiss(
          entry => all || entry.name === 'confirmation' || entry.name === 'dayActions' ||
            (entry.name === 'infoSheet' && page.data.infoSheetMode === 'recap'),
          {
            extra: { selectedDayDetail: null, monthlyRecap: null, dayActionBusy: false },
            force: Boolean(page.data.dayActionBusy)
          }
        )
      },
      open(name, extra) {
        if (page.data.pageHidden) return
        controller.open(name, extra)
        if (name === 'infoSheet') renderVinyl(page)
      },
      openConfirmation(panel) {
        return controller.openConfirmation(panel)
      },
      confirmationAction(id) {
        controller.confirmationAction(id)
      },
      cancelConfirmation() {
        controller.cancelConfirmation()
      },
      refreshVinyl() {
        renderVinyl(page)
      },
      isCovered(name) {
        return controller.isCovered(name)
      },
      close(name) {
        controller.close(name)
      },
      dragRelease(detail) {
        controller.dragRelease(detail)
      },
      dragCancel(detail) {
        controller.dragCancel(detail)
      },
      systemBack() {
        controller.systemBack()
      }
    }
  }
  return page._homepageSheets
}

module.exports = { homepageSheetData, homepageSheets }
