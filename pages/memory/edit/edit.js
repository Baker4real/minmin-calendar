const recordCommands = require('../../../utils/recordCommands')
const { confirmationSheet, confirmationSheetData } = require('../../../utils/confirmationSheet')
const { datePickerSheet, datePickerSheetData } = require('../../../utils/datePickerSheet')
const { probeReducedMotion } = require('../../../utils/sheetLifecycle')
const safeArea = require('../../../utils/safeArea')
const { withPageVisibility } = require('../../../utils/pageVisibility')
const { getWindowWidth, getWindowHeight } = require('../../../utils/wxWindow')
const { memoryNoteCursorSpacingPx, memoryNoteMinHeightPx } = require('../../../utils/memoryEditorLayout')

const NOTE_LIMIT = 500

function resolveNoteLayout(isEdit = false) {
  const width = getWindowWidth() || 375
  return {
    noteCursorSpacing: memoryNoteCursorSpacingPx(width),
    noteMinHeightPx: memoryNoteMinHeightPx({
      windowWidth: width,
      windowHeight: getWindowHeight() || 844,
      navBarHeight: safeArea.getNavBarHeight(),
      safeBottom: safeArea.getSafeBottom(),
      isEdit
    })
  }
}

Page(withPageVisibility({
  data: {
    safeTop: safeArea.getSafeTop(),
    safeBottom: safeArea.getSafeBottom(),
    navBarHeight: safeArea.getNavBarHeight(),
    capsuleRight: safeArea.getCapsuleRightInset(),
    ...safeArea.getNavTitlePadding('back'),
    noteFocused: false,
    keyboardHeight: 0,
    ...resolveNoteLayout(false),
    ...confirmationSheetData(),
    ...datePickerSheetData()
  },

  onLoad(options) {
    const layout = resolveNoteLayout(Boolean(options && options.id))
    let layoutApplied = false
    this._editSession = recordCommands.openRecordEditSession({
      kind: 'memory',
      route: options,
      render: state => {
        if (!layoutApplied) {
          layoutApplied = true
          this.setData({ ...layout, ...state })
          return
        }
        this.setData(state)
      },
      confirm: confirmation => confirmationSheet(this).open(confirmation)
    })
  },

  onHide() {
    if (this.data.noteFocused) this.onNoteBlur()
    this._editSession.onHide()
  },

  onUnload() {
    this._editSession.onUnload()
    confirmationSheet(this).unload()
    datePickerSheet(this).unload()
  },

  onReady() {
    probeReducedMotion(this)
  },

  openMemoryDatePicker(event) {
    if (this.data.saving) return
    datePickerSheet(this).open({
      openedAt: event && Number.isFinite(event.timeStamp) ? event.timeStamp : null,
      label: '日期',
      value: this.data.date,
      maxDate: this.data.maxDate,
      onConfirm: date => this.onDateChange({ detail: { value: date } })
    })
  },

  onDatePickerChange(e) {
    datePickerSheet(this).change(e.detail.value, e)
  },

  onDatePickerPickStart(e) {
    datePickerSheet(this).pickStart(e)
  },

  onDatePickerPickEnd(e) {
    datePickerSheet(this).pickEnd(e)
  },

  onDatePickerConfirm(event) {
    datePickerSheet(this).confirm(event)
  },

  onDateChange(e) {
    this._editSession.changeField('date', e.detail.value)
  },

  onNoteInput(e) {
    const note = e.detail.value
    // Match the counter's UTF-16 limit without splitting a pasted character.
    const end = note.codePointAt(NOTE_LIMIT - 1) > 0xffff ? NOTE_LIMIT - 1 : NOTE_LIMIT
    this._editSession.changeField('note', note.slice(0, end))
  },

  onNoteFocus(e) {
    if (this.data.pageHidden) return
    this.setData({ noteFocused: true, keyboardHeight: e.detail.height || 0 })
  },

  onNoteKeyboardHeightChange(e) {
    if (this.data.noteFocused) this.setData({ keyboardHeight: e.detail.height })
  },

  onNoteBlur() {
    this.setData({ noteFocused: false, keyboardHeight: 0 })
  },

  discardDraft() {
    this._editSession.discardDraft()
  },

  goBack() {
    wx.navigateBack()
  },

  save() {
    if (this.data.pageHidden || this.data.datePickerMounted) return
    return this._editSession.save()
  },

  delete(event) {
    if (this.data.pageHidden || this.data.confirmationMounted) return
    this._confirmationStartedAt = event?.timeStamp
    return this._editSession.delete()
  },

  onDatePickerMask() {
    datePickerSheet(this).cancel()
  },

  onDatePickerClose() {
    datePickerSheet(this).cancel()
  },

  onConfirmationAction(e) {
    const { action } = e.currentTarget.dataset
    if (this.data.pageHidden && action !== 'cancel') return
    const startedAt = this._confirmationStartedAt
    if (Number.isFinite(startedAt) && Number.isFinite(e.timeStamp) && e.timeStamp < startedAt) return
    confirmationSheet(this).action(action)
  },

  onConfirmationMask() {
    confirmationSheet(this).cancel()
  },

  onConfirmationClose() {
    confirmationSheet(this).cancel()
  },

  onSheetDragRelease(detail) {
    confirmationSheet(this).dragRelease(detail)
    datePickerSheet(this).dragRelease(detail)
  },

  onSheetDragCancel(detail) {
    confirmationSheet(this).dragCancel(detail)
    datePickerSheet(this).dragCancel(detail)
  },

  onSheetSystemBack() {
    if (this.data.datePickerMounted) datePickerSheet(this).systemBack()
    else confirmationSheet(this).systemBack()
  },

  noop() {}
}))
