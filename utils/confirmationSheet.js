// 非首页统一弹层注册表：确认面板、日期选择器与设置使用说明共用一套遮挡装饰器、拖拽与系统返回。
// open 返回 Promise：业务动作给出它的 id，所有取消路径都返回 null。
const { createSheetRegistry } = require('./sheetLifecycle')

// 行顺序即堆叠遮挡与系统返回优先级：datePicker（编辑页顶层）→ confirmation → help（设置页底层）。
const nonHomeRegistry = createSheetRegistry({
  sheets: [
    { name: 'datePicker', dragClearKey: 'datePickerDragClear' },
    { name: 'confirmation', kind: 'confirmation', dragClearKey: 'confirmationDragClear' },
    { name: 'help', visibleKey: 'helpOpen', dragClearKey: 'helpDragClear' }
  ]
})

function nonHomeSheets(page) {
  return nonHomeRegistry.forPage(page)
}

function nonHomeSheetData(names, options) {
  return nonHomeRegistry.initialData(names, options)
}

function confirmationSheetData() {
  return nonHomeSheetData(['confirmation'])
}

function confirmationSheet(page) {
  if (page._confirmationSheet) return page._confirmationSheet

  const controller = nonHomeSheets(page)
  const sheet = controller.sheet('confirmation')

  page._confirmationSheet = {
    open(panel) {
      return controller.openConfirmation(panel)
    },
    action(id) {
      controller.confirmationAction(id)
    },
    cancel() {
      controller.cancelConfirmation()
    },
    dragRelease(detail) {
      sheet.dragRelease(detail)
    },
    dragCancel(detail) {
      sheet.dragCancel(detail)
    },
    systemBack() {
      controller.systemBack()
    },
    unload() {
      sheet.unload()
    }
  }
  return page._confirmationSheet
}

// 设置「使用说明」没有 Promise 结果，复用同一份非首页注册表与遮挡装饰器。
function settingsHelpSheet(page) {
  if (!page._settingsHelpSheet) {
    const controller = nonHomeSheets(page)
    const sheet = controller.sheet('help')
    page._settingsHelpSheet = {
      open: (targetPage = page, extra) => sheet.lifecycle.open(targetPage, extra),
      leave: (targetPage = page, onUnmount, extra) => sheet.lifecycle.leave(targetPage, onUnmount, extra),
      isMounted: (targetPage = page) => sheet.lifecycle.isMounted(targetPage),
      dragRelease: (_, detail) => sheet.dragRelease(detail),
      dragCancel: (_, detail) => sheet.dragCancel(detail),
      systemBack: () => controller.systemBack()
    }
  }
  return page._settingsHelpSheet
}

module.exports = { confirmationSheetData, confirmationSheet, settingsHelpSheet, nonHomeSheets, nonHomeSheetData }
