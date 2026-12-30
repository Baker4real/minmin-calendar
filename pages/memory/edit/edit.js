const recordCommands = require('../../../utils/recordCommands')

function isCountStepBlocked(data) {
  return Boolean(
    data.saving ||
    data.deleting ||
    data.submitted ||
    data.datePickerMounted ||
    data.confirmationMounted ||
    data.pageHidden ||
    data.isEdit
  )
}

Page(recordCommands.withRecordEditPage({
  kind: 'memory',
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
    },
    decreaseCount(_, session) {
      if (isCountStepBlocked(this.data)) return
      if (this.data.count <= 1) return
      session.changeField('count', this.data.count - 1)
    },
    increaseCount(_, session) {
      if (isCountStepBlocked(this.data)) return
      if (this.data.count >= 9) return
      session.changeField('count', this.data.count + 1)
    }
  }
}))
