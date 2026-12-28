const recordCommands = require('../../../utils/recordCommands')
const safeArea = require('../../../utils/safeArea')
const { getWindowWidth, getWindowHeight } = require('../../../utils/wxWindow')
const { memoryNoteCursorSpacingPx, memoryNoteMinHeightPx } = require('../../../utils/memoryEditorLayout')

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

Page(recordCommands.withRecordEditPage({
  kind: 'memory',
  data: resolveNoteLayout(false),
  initialLoadData: options => resolveNoteLayout(Boolean(options && options.id)),
  datePickers: {
    openMemoryDatePicker: page => ({
      label: '日期',
      value: page.data.date,
      onConfirm: date => page.onDateChange({ detail: { value: date } })
    })
  },
  methods: {
    onDateChange(e, session) {
      session.changeField('date', e.detail.value)
    }
  }
}))
