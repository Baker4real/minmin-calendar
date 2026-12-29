const recordCommands = require('../../../utils/recordCommands')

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
      if (this.data.saving || this.data.deleting || this.data.submitted || this.data.pageHidden || this.data.isEdit) return
      if (this.data.count <= 1) return
      session.changeField('count', this.data.count - 1)
    },
    increaseCount(_, session) {
      if (this.data.saving || this.data.deleting || this.data.submitted || this.data.pageHidden || this.data.isEdit) return
      if (this.data.count >= 9) return
      session.changeField('count', this.data.count + 1)
    }
  }
}))
