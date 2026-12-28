const recordCommands = require('../../../utils/recordCommands')
const cycle = require('../../../utils/cycle')

Page(recordCommands.withRecordEditPage({
  kind: 'period',
  blockSaveWhileNoteFocused: true,
  data: {
    statusOptions: cycle.PERIOD_STATUS_OPTIONS.map(item => ({ ...item, hint: cycle.periodStatusHint(item.value) })),
    flowOptions: cycle.FLOW_OPTIONS.map((item, index) => ({
      ...item,
      degreeDots: Array.from({ length: index + 1 }, (_, dot) => dot + 1)
    })),
    symptomGroups: cycle.buildSymptomOptions()
  },
  datePickers: {
    openStartDatePicker: page => ({
      label: '开始日期',
      value: page.data.startDate,
      onConfirm: date => page.onStartChange({ detail: { value: date } })
    }),
    openEndDatePicker: page => (page.data.status !== 'known-end' ? null : {
      label: '结束日期',
      value: page.data.endDate,
      minDate: page.data.startDate,
      onConfirm: date => page.onEndChange({ detail: { value: date } })
    })
  },
  methods: {
    onStartChange(e, session) {
      session.changeField('startDate', e.detail.value)
    },
    onEndChange(e, session) {
      session.changeField('endDate', e.detail.value)
    },
    selectStatus(e, session) {
      session.changeField('status', e.currentTarget.dataset.value)
    },
    selectFlow(e, session) {
      session.changeField('flow', e.currentTarget.dataset.value)
    },
    toggleSymptom(e, session) {
      session.changeField('symptoms', e.currentTarget.dataset.value)
    },
    openStartDateOwner(_, session) {
      return session.openStartDateOwner()
    }
  }
}))
