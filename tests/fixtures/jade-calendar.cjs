// #298 的跨月示例：每次返回新记录，预览与测试共用输入，不存预测结果。
function jadeCalendar() {
  return {
    today: '2026-06-22',
    periods: [
      { _id: 'may', startDate: '2026-05-04', endDate: '2026-05-08', status: 'known-end' },
      { _id: 'june', startDate: '2026-06-01', endDate: '2026-06-05', status: 'known-end' }
    ],
    memories: ['05-16', '05-28', '06-03', '06-12', '06-12', '06-20'].map((date, i) => ({
      _id: `example-${i}`, date: `2026-${date}`
    }))
  }
}

module.exports = jadeCalendar

if (require.main === module) {
  const { buildHomeCalendarState } = require('../../utils/homeCalendarState')
  const data = jadeCalendar()
  for (const month of [4, 5, 6]) {
    const { days, monthSummaryLine, homeStatus } = buildHomeCalendarState({ ...data, year: 2026, month })
    const dates = flag => days.filter(day => day[flag]).map(day => day.date)
    console.log(JSON.stringify({
      month: month + 1, today: data.today, status: homeStatus.text, summary: monthSummaryLine,
      period: dates('isPeriod'), hearts: dates('isMemory'), predicted: dates('isPredict')
    }))
  }
}
