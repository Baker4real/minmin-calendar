const recordCommands = require('../../../utils/recordCommands')
const { confirmationSheet, confirmationSheetData } = require('../../../utils/confirmationSheet')
const { datePickerSheet, datePickerSheetData } = require('../../../utils/datePickerSheet')
const { probeReducedMotion } = require('../../../utils/sheetLifecycle')
const safeArea = require('../../../utils/safeArea')
const { withPageVisibility } = require('../../../utils/pageVisibility')
const { getWindowWidth, getWindowHeight } = require('../../../utils/wxWindow')
const { memoryNoteMinHeightPx } = require('../../../utils/memoryEditorLayout')

Page(withPageVisibility({
  data: {
    safeTop: safeArea.getSafeTop(),
    safeBottom: safeArea.getSafeBottom(),
    navBarHeight: safeArea.getNavBarHeight(),
    capsuleRight: safeArea.getCapsuleRightInset(),
    ...safeArea.getNavTitlePadding('back'),
    noteFocused: false,
    noteMinHeightPx: memoryNoteMinHeightPx({
      windowWidth: getWindowWidth() || 375,
      windowHeight: getWindowHeight() || 844,
      navBarHeight: safeArea.getNavBarHeight(),
      safeBottom: safeArea.getSafeBottom()
    }),
    ...confirmationSheetData(),
    ...datePickerSheetData()
  },

  onLoad(options) {
    this._editSession = recordCommands.openRecordEditSession({
      kind: 'memory',
      route: options,
      render: state => this.setData(state),
      confirm: confirmation => confirmationSheet(this).open(confirmation)
    })
  },

  onHide() {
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
    this._editSession.changeField('note', e.detail.value)
  },

  onNoteFocus() {
    this.setData({ noteFocused: true })
  },

  onNoteBlur() {
    this.setData({ noteFocused: false })
  },

  discardDraft() {
    this._editSession.discardDraft()
  },

  goBack() {
    wx.navigateBack()
  },

  save() {
    if (this.data.datePickerMounted) return
    return this._editSession.save()
  },

  delete() {
    return this._editSession.delete()
  },

  onDatePickerMask() {
    datePickerSheet(this).cancel()
  },

  onDatePickerClose() {
    datePickerSheet(this).cancel()
  },

  onConfirmationAction(e) {
    confirmationSheet(this).action(e.currentTarget.dataset.action)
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
