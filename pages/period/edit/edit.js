const recordCommands = require('../../../utils/recordCommands')
const cycle = require('../../../utils/cycle')
const { confirmationSheet, confirmationSheetData } = require('../../../utils/confirmationSheet')
const { datePickerSheet, datePickerSheetData } = require('../../../utils/datePickerSheet')
const { probeReducedMotion } = require('../../../utils/sheetLifecycle')
const safeArea = require('../../../utils/safeArea')
const { withPageVisibility } = require('../../../utils/pageVisibility')

Page(withPageVisibility({
  data: {
    safeTop: safeArea.getSafeTop(),
    safeBottom: safeArea.getSafeBottom(),
    navBarHeight: safeArea.getNavBarHeight(),
    capsuleRight: safeArea.getCapsuleRightInset(),
    ...safeArea.getNavTitlePadding('back'),
    noteFocused: false,
    keyboardHeight: 0,
    statusOptions: cycle.PERIOD_STATUS_OPTIONS.map(item => ({ ...item, hint: cycle.periodStatusHint(item.value) })),
    flowOptions: cycle.FLOW_OPTIONS.map((item, index) => ({
      ...item,
      degreeDots: Array.from({ length: index + 1 }, (_, dot) => dot + 1)
    })),
    symptomGroups: cycle.buildSymptomOptions(),
    ...confirmationSheetData(),
    ...datePickerSheetData()
  },

  onLoad(options) {
    this._editSession = recordCommands.openRecordEditSession({
      kind: 'period',
      route: options,
      render: state => this.setData(state),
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

  openStartDatePicker(event) {
    if (this.data.saving) return
    datePickerSheet(this).open({
      openedAt: event && Number.isFinite(event.timeStamp) ? event.timeStamp : null,
      label: '开始日期',
      value: this.data.startDate,
      maxDate: this.data.maxDate,
      onConfirm: date => this.onStartChange({ detail: { value: date } })
    })
  },

  openEndDatePicker(event) {
    if (this.data.saving || this.data.status !== 'known-end') return
    datePickerSheet(this).open({
      openedAt: event && Number.isFinite(event.timeStamp) ? event.timeStamp : null,
      label: '结束日期',
      value: this.data.endDate,
      minDate: this.data.startDate,
      maxDate: this.data.maxDate,
      onConfirm: date => this.onEndChange({ detail: { value: date } })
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

  onStartChange(e) {
    this._editSession.changeField('startDate', e.detail.value)
  },

  onEndChange(e) {
    this._editSession.changeField('endDate', e.detail.value)
  },

  selectStatus(e) {
    this._editSession.changeField('status', e.currentTarget.dataset.value)
  },

  onNoteInput(e) {
    this._editSession.changeField('note', e.detail.value)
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

  selectFlow(e) {
    this._editSession.changeField('flow', e.currentTarget.dataset.value)
  },

  toggleSymptom(e) {
    this._editSession.changeField('symptoms', e.currentTarget.dataset.value)
  },

  discardDraft() {
    this._editSession.discardDraft()
  },

  openStartDateOwner() {
    return this._editSession.openStartDateOwner()
  },

  goBack() {
    wx.navigateBack()
  },

  save(event) {
    if (this.data.pageHidden || this.data.confirmationMounted || this.data.saving) return
    if (this.data.noteFocused || this.data.datePickerMounted) return
    this._confirmationStartedAt = event?.timeStamp
    return this._editSession.save()
  },

  delete(event) {
    if (this.data.pageHidden || this.data.confirmationMounted || this.data.saving) return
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
