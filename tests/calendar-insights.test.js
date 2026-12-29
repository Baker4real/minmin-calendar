const assert = require('node:assert/strict')
const test = require('node:test')

const cycle = require('../utils/cycle')
const insights = require('../utils/calendarInsights')
const jadeCalendar = require('./fixtures/jade-calendar.cjs')

test('buildPredictionExplanation turns prediction math into plain copy', () => {
  const prediction = cycle.predictNextPeriod([
    period('2026-01-01', '2026-01-05'),
    period('2026-01-29', '2026-02-02'),
    period('2026-02-26', '2026-03-02'),
    period('2026-04-20', '2026-04-24'),
    period('2026-05-18', '2026-05-22'),
    period('2026-06-15', '2026-06-19'),
    period('2026-07-13', '2026-07-17')
  ])

  assert.deepEqual(insights.buildPredictionExplanation(prediction, [], { today: '2026-08-10' }), {
    available: true,
    title: '预测说明',
    summary: '预计 8月10⁠日 开始，\n前后 1 天是可能开始的窗口',
    lines: [
      '参考最近 5 次有效周期',
      '平均周期 28 天，通常持续 5 天（按最近最多 6 次已完成记录中位数）',
      '最近几次很规律，估得比较准',
      '已忽略 1 次波动较大的记录',
      '根据记录估算，不是医疗建议'
    ],
    lineItems: [
      { key: 'prediction:0', text: '参考最近 5 次有效周期' },
      { key: 'prediction:1', text: '平均周期 28 天，通常持续 5 天（按最近最多 6 次已完成记录中位数）' },
      { key: 'prediction:2', text: '最近几次很规律，估得比较准' },
      { key: 'prediction:3', text: '已忽略 1 次波动较大的记录' },
      { key: 'prediction:4', text: '根据记录估算，不是医疗建议' }
    ]
  })
})

test('buildPredictionExplanation uses the three-sentence delayed version for both late statuses', () => {
  const periods = [
    period('2026-05-18', '2026-05-22'),
    period('2026-06-15', '2026-06-19'),
    period('2026-07-13', '2026-07-17')
  ]

  for (const [today, lateDays] of [['2026-08-12', 2], ['2026-08-19', 9]]) {
    const prediction = cycle.predictNextPeriod(periods, { today })
    assert.equal(cycle.buildHomeStatusLine(periods, { today, prediction }).status, today === '2026-08-12' ? 'late' : 'late-too-long')

    assert.deepEqual(insights.buildPredictionExplanation(prediction, periods, { today }), {
      available: true,
      title: '预测说明',
      summary: `原本估在 8月10⁠日 前后 1 天，现在已经过了 ${lateDays} 天`,
      lines: [
        '已经开始了就记经期；漏记了，在日历上点那一天补记',
        '根据记录估算，不是医疗建议'
      ],
      lineItems: [
        { key: 'prediction:0', text: '已经开始了就记经期；漏记了，在日历上点那一天补记' },
        { key: 'prediction:1', text: '根据记录估算，不是医疗建议' }
      ],
      periodAction: { label: '记经期' }
    })
  }
})

test('buildPredictionExplanation puts the overdue ongoing-period sentence at the top', () => {
  const today = '2026-06-26'
  const ongoing = { _id: 'live', startDate: '2026-06-20', status: 'ongoing' }
  const withoutPrediction = insights.buildPredictionExplanation(null, [ongoing], { today })
  assert.equal(withoutPrediction.summary, [
    '这次已经 7 天，比预期的 5 天多；结束了就点「记结束」',
    '记两次经期后就能估下次'
  ].join('\n'))

  const periods = [
    period('2026-04-24', '2026-04-28'),
    period('2026-05-22', '2026-05-26'),
    ongoing
  ]
  const prediction = cycle.predictNextPeriod(periods, { today })
  const withPrediction = insights.buildPredictionExplanation(prediction, periods, { today })
  assert.equal(withPrediction.summary.split('\n')[0], '这次已经 7 天，比预期的 5 天多；结束了就点「记结束」')
  assert.equal(withPrediction.summary.split('\n').length, 3)
})

test('prediction explanation uses the shared date and spoken confidence, not a confidence grade', () => {
  const prediction = cycle.predictNextPeriod([
    period('2026-01-01', '2026-01-05'),
    period('2026-01-29', '2026-02-02'),
    period('2026-02-26', '2026-03-02'),
    period('2026-03-26', '2026-03-30')
  ])

  const explanation = insights.buildPredictionExplanation(prediction, [], { today: '2026-04-23' })

  assert.equal(explanation.summary, `预计 ${prediction.nextDisplay} 开始，\n前后 1 天是可能开始的窗口`)
  assert.equal(explanation.summary.includes('08月'), false)
  assert.equal(explanation.lines.includes('已经有几次记录，大致可以参考'), true)
  assert.equal(explanation.lines.some(line => line.startsWith('置信度：')), false)
  assert.equal(explanation.lines.at(-1), '根据记录估算，不是医疗建议')
})

test('prediction summary names the possible start window instead of promising it is normal', () => {
  // 只有一个有效周期：窗口是预计开始日前后 3 天（7月24⁠日–7月30⁠日）
  const prediction = cycle.predictNextPeriod([
    period('2026-06-01', '2026-06-05'),
    period('2026-06-29', '2026-07-03')
  ], { today: '2026-07-10' })
  assert.equal(prediction.rangeDisplay, '7月24⁠日–7月30⁠日')

  const explanation = insights.buildPredictionExplanation(prediction, [], { today: '2026-07-10' })

  // 首句只描述可能开始的窗口，天数与预测窗口一致；不做「正常」或健康保证
  assert.equal(explanation.summary, '预计 7月27⁠日 开始，\n前后 3 天是可能开始的窗口')
  assert.doesNotMatch(explanation.summary, /正常|健康/)
  // 非医疗建议声明继续留在说明末尾
  assert.equal(explanation.lines.at(-1), '根据记录估算，不是医疗建议')
})

test('buildMonthlyRecap with unsynced periods keeps known details and omits the total and prediction', () => {
  const { today, periods } = jadeCalendar()
  const prediction = cycle.predictNextPeriod(periods, { today })
  const recap = insights.buildMonthlyRecap({
    year: 2026, month: 5, today, periods, prediction, periodsSynced: false,
    memories: [{ date: '2026-06-12', note: '散步' }]
  })

  assert.equal(recap.periodDays, null)
  assert.equal(recap.memoryCount, 1)
  assert.equal(recap.summaryLine, '本月 经期未同步 · 欢乐时光 1 条')
  assert.equal(recap.periodSummary, '本月经期未同步')
  assert.equal(recap.predictionSummary, '经期未同步，暂不预测')
  assert.equal(recap.copyText, [
    '2026年6月小结', '本月经期未同步', '留下 1 条欢乐时光', '经期未同步，暂不预测',
    '经期：6月1⁠日–6月5⁠日，5 天', '欢乐时光：6月12⁠日，日期打点'
  ].join('\n'))
  assert.equal('shareText' in recap, false)
  assert.equal('shareTitle' in recap, false)
  assert.doesNotMatch(recap.copyText, /散步|未写正文/)
})

test('buildMonthlyRecap with unsynced memories keeps the period union and local date markers without a memory total', () => {
  const recap = insights.buildMonthlyRecap({
    year: 2026, month: 5, today: '2026-06-05', memoriesSynced: false,
    periods: [
      { startDate: '2026-06-04', status: 'ongoing' },
      period('2026-05-30', '2026-06-04'),
      { startDate: '2026-06-03', status: 'unknown-end' }
    ],
    memories: [{ date: '2026-06-02', note: '本地记录' }]
  })

  assert.equal(recap.memoryCount, null)
  assert.equal(recap.periodDays, 5)
  assert.equal(recap.summaryLine, '本月 经期 5 天 · 欢乐时光未同步')
  assert.equal(recap.memorySummary, '本月欢乐时光未同步')
  assert.equal(recap.copyText, [
    '2026年6月小结', '本月 5 天', '本月欢乐时光未同步', '下次预测暂无，记录更多后会更稳',
    '经期：6月4⁠日–6月5⁠日，进行中，本月 2 天',
    '经期：5月30⁠日–6月4⁠日，整段 6 天，本月 4 天',
    '经期：6月3⁠日，结束日期不详',
    '欢乐时光：6月2⁠日，日期打点'
  ].join('\n'))
  assert.doesNotMatch(recap.copyText, /本地记录|未写正文/)
})

test('buildMonthlyRecap distinguishes an unsynced empty snapshot from a synced empty month', () => {
  const month = { year: 2026, month: 5, today: '2026-06-22' }
  const partial = insights.buildMonthlyRecap({ ...month, periodsSynced: false, memoriesSynced: false })
  const synced = insights.buildMonthlyRecap(month)

  assert.deepEqual([partial.periodDays, partial.memoryCount], [null, null])
  assert.equal(partial.summaryLine, '本月 经期未同步 · 欢乐时光未同步')
  assert.deepEqual(partial.highlightItems, [])
  assert.equal(partial.copyText, '2026年6月小结\n本月经期未同步\n本月欢乐时光未同步\n经期未同步，暂不预测')
  assert.deepEqual([synced.periodDays, synced.memoryCount], [0, 0])
  assert.equal(synced.summaryLine, '本月 经期 0 天 · 欢乐时光 0 条')
  assert.equal(synced.copyText, '2026年6月小结\n本月暂无经期记录\n本月还没有欢乐时光\n下次预测暂无，记录更多后会更稳')
})

test('Jade June recap text covers five days and projects four memory markers on three dates without notes or identities', () => {
  const { today, periods, memories } = jadeCalendar()
  const identity = { createdBy: 'private-openid', roomCode: 'private-room', createdByMe: true }
  const notes = ['五月一条', '五月另一条', '六月初', '先写的十二日', '后写的十二日\n保留换行', '二十日']
  const prediction = cycle.predictNextPeriod(periods, { today })
  const recap = insights.buildMonthlyRecap({
    year: 2026, month: 5, today, prediction,
    periods: periods.map(record => ({ ...record, ...identity, note: '不复制这条经期备注' })),
    memories: memories.map((record, index) => ({ ...record, ...identity, note: notes[index] })).reverse()
  })

  assert.equal(recap.periodDays, 5)
  assert.equal(recap.memoryCount, 4)
  assert.equal(recap.periodCaption, '经期 1 次，共 5 天')
  assert.equal(recap.memoryCaption, '欢乐时光 4 条')
  assert.equal(recap.summaryLine, '本月 经期 5 天 · 欢乐时光 4 条')
  assert.equal(recap.copyLabel, '复制整月小结')
  assert.equal(recap.copyScopeHint, '含经期明细和欢乐时光打点')
  assert.equal(recap.copyAriaLabel, '复制整月小结，含经期明细和欢乐时光打点')
  const nbsp = String.fromCharCode(0x00a0)
  assert.deepEqual(recap.highlightItems.map(({ kind, dateBadge, summary }) => [kind, dateBadge, summary]), [
    ['period', '6月1⁠日–6月5⁠日', `5${nbsp}天`],
    ['memory', '6月20⁠日', '日期打点'],
    ['memory', '6月12⁠日', `第 1${nbsp}次`],
    ['memory', '6月12⁠日', `第 2${nbsp}次`],
    ['memory', '6月3⁠日', '日期打点']
  ])
  assert.equal(recap.copyText, [
    '2026年6月小结', '本月记录了 1 次经期，共 5 天', '留下 4 条欢乐时光',
    '下次预测 6月29⁠日，区间 6月26⁠日–7月2⁠日，记录还不多，仅供参考',
    '经期：6月1⁠日–6月5⁠日，5 天',
    '欢乐时光：6月20⁠日，日期打点',
    `欢乐时光：6月12⁠日，第 1${nbsp}次`,
    `欢乐时光：6月12⁠日，第 2${nbsp}次`,
    '欢乐时光：6月3⁠日，日期打点'
  ].join('\n'))
  assert.doesNotMatch(JSON.stringify(recap), /private-openid|private-room|example-\d|june|createdByMe|我记的|TA 记的|经期备注|六月初|先写的|后写的|二十日|未写正文|正文/)
})

test('buildMonthlyRecap creates a structured copyable recap with projected highlight kinds', () => {
  const prediction = cycle.predictNextPeriod([
    period('2026-04-18', '2026-04-22'),
    period('2026-05-16', '2026-05-20'),
    period('2026-06-13', '2026-06-17'),
    period('2026-07-11', '2026-07-15')
  ])

  const recap = insights.buildMonthlyRecap({
    year: 2026,
    month: 7,
    periods: [
      {
        startDate: '2026-08-09',
        endDate: '2026-08-13',
        duration: 5,
        flow: 'heavy',
        symptoms: ['cramps']
      },
      period('2026-07-11', '2026-07-15')
    ],
    memories: [
      { date: '2026-08-07', note: '七夕晚餐' },
      { date: '2026-08-22', note: '一起看电影' }
    ],
    prediction
  })

  assert.equal(recap.title, '本月小结')
  assert.equal(recap.subtitle, '2026年8月')
  assert.equal(recap.copyTitle, '2026年8月小结')
  assert.equal('shareTitle' in recap, false)
  assert.equal('shareText' in recap, false)
  assert.equal(recap.periodSummary, '本月记录了 1 次经期，共 5 天')
  assert.equal(recap.memorySummary, '留下 2 条欢乐时光')
  assert.equal(recap.periodCaption, '经期 1 次，共 5 天')
  assert.equal(recap.memoryCaption, '欢乐时光 2 条')
  assert.equal(recap.predictionSummary, '下次预测 8月8⁠日，区间 8月7⁠日–8月9⁠日，已经有几次记录，大致可以参考')
  assert.deepEqual(recap.highlights, [
    '经期：8月9⁠日–8月13⁠日，5 天，经量 量多，痛经',
    '欢乐时光：8月7⁠日，日期打点',
    '欢乐时光：8月22⁠日，日期打点'
  ])
  assert.deepEqual(recap.highlightItems, [
    {
      key: 'recap:0',
      kind: 'period',
      text: '经期：8月9⁠日–8月13⁠日，5 天，经量 量多，痛经',
      dateBadge: '8月9⁠日–8月13⁠日',
      summary: '5 天，经量 量多，痛经'
    },
    {
      key: 'recap:1',
      kind: 'memory',
      text: '欢乐时光：8月7⁠日，日期打点',
      dateBadge: '8月7⁠日',
      summary: '日期打点'
    },
    {
      key: 'recap:2',
      kind: 'memory',
      text: '欢乐时光：8月22⁠日，日期打点',
      dateBadge: '8月22⁠日',
      summary: '日期打点'
    }
  ])
  assert.equal(recap.copyText.split('\n')[0], '2026年8月小结')
  assert.match(recap.copyText, /本月记录了 1 次经期，共 5 天/)
  assert.match(recap.copyText, /留下 2 条欢乐时光/)
  assert.match(recap.copyText, /下次预测 8月8⁠日，区间 8月7⁠日–8月9⁠日，已经有几次记录，大致可以参考/)
  assert.equal(recap.copyText.includes('（中）'), false)
  assert.deepEqual(recap.copyText.split('\n').slice(-recap.highlights.length), recap.highlights)
  assert.doesNotMatch(JSON.stringify(recap), /置信度|七夕晚餐|一起看电影/)
})

test('buildMonthlyRecap keeps period duration and days in viewed month as two numbers when stored duration conflicts', () => {
  const spanning = {
    startDate: '2026-08-28',
    endDate: '2026-09-01',
    duration: 99
  }

  const august = insights.buildMonthlyRecap({
    year: 2026,
    month: 7,
    periods: [spanning]
  })

  assert.deepEqual(august.highlights, [
    '经期：8月28⁠日–9月1⁠日，整段 5 天，本月 4 天'
  ])
  assert.equal(august.periodSummary, '本月 4 天')
  assert.equal(august.copyText.includes('本月开始'), false)
  assert.equal(august.copyText.includes('从上月延续'), false)
})

test('buildMonthlyRecap states period duration and days in viewed month separately when a period spans months', () => {
  const spanning = period('2026-08-28', '2026-09-01')

  const august = insights.buildMonthlyRecap({
    year: 2026,
    month: 7,
    periods: [spanning]
  })
  const september = insights.buildMonthlyRecap({
    year: 2026,
    month: 8,
    periods: [spanning]
  })

  assert.equal(august.periodSummary, '本月 4 天')
  assert.deepEqual(august.highlights, [
    '经期：8月28⁠日–9月1⁠日，整段 5 天，本月 4 天'
  ])
  assert.equal(september.periodSummary, '本月 1 天')
  assert.deepEqual(september.highlights, [
    '经期：8月28⁠日–9月1⁠日，整段 5 天，本月 1 天'
  ])
  assert.match(august.copyText, /本月 4 天/)
  assert.match(august.copyText, /经期：8月28⁠日–9月1⁠日，整段 5 天，本月 4 天/)
  assert.match(september.copyText, /本月 1 天/)
  assert.equal(september.copyText.includes('从上月延续'), false)
  assert.equal(august.copyText.includes('本月开始'), false)
  assert.doesNotMatch(september.copyText, /本月记录了 1 次经期，共 1 天/)
})

test('buildMonthlyRecap counts two periods continued from the previous month', () => {
  const recap = insights.buildMonthlyRecap({
    year: 2026,
    month: 8,
    periods: [
      period('2026-08-28', '2026-09-01'),
      period('2026-08-30', '2026-09-03')
    ]
  })

  // #177：9月1⁠日同时被两条覆盖，总数只算一次；各条本月天数仍为 1 与 3。
  assert.equal(recap.periodSummary, '本月 3 天')
  assert.equal(recap.copyText.includes('从上月延续'), false)
  assert.deepEqual(recap.highlights, [
    '经期：8月28⁠日–9月1⁠日，整段 5 天，本月 1 天',
    '经期：8月30⁠日–9月3⁠日，整段 5 天，本月 3 天'
  ])
})

test('buildMonthlyRecap splits started and continued counts when a month has both', () => {
  const recap = insights.buildMonthlyRecap({
    year: 2026,
    month: 8,
    periods: [
      period('2026-08-28', '2026-09-01'),
      period('2026-09-20', '2026-09-24')
    ]
  })

  assert.equal(recap.periodSummary, '本月 6 天')
  assert.equal(recap.copyText.includes('从上月延续'), false)
  assert.equal(recap.copyText.includes('本月开始'), false)
  assert.deepEqual(recap.highlights, [
    '经期：8月28⁠日–9月1⁠日，整段 5 天，本月 1 天',
    '经期：9月20⁠日–9月24⁠日，5 天'
  ])
})

test('buildMonthlyRecap uses the same started and continued copy across a year boundary', () => {
  const spanning = period('2026-12-28', '2027-01-01')

  const december = insights.buildMonthlyRecap({
    year: 2026,
    month: 11,
    periods: [spanning],
    today: '2026-10-10'
  })
  const january = insights.buildMonthlyRecap({
    year: 2027,
    month: 0,
    periods: [spanning],
    today: '2026-10-10'
  })

  assert.equal(december.periodSummary, '本月 4 天')
  assert.deepEqual(december.highlights, [
    '经期：12月28⁠日–2027年1月1⁠日，整段 5 天，本月 4 天'
  ])
  assert.equal(january.periodSummary, '本月 1 天')
  assert.equal(january.copyText.includes('从上月延续'), false)
  assert.deepEqual(january.highlights, [
    '经期：12月28⁠日–2027年1月1⁠日，整段 5 天，本月 1 天'
  ])
})

test('buildMonthlyRecap keeps flow and symptoms after spanning duration labels', () => {
  const recap = insights.buildMonthlyRecap({
    year: 2026,
    month: 8,
    periods: [{
      startDate: '2026-08-28',
      endDate: '2026-09-01',
      duration: 5,
      flow: 'heavy',
      symptoms: ['cramps']
    }]
  })

  assert.deepEqual(recap.highlights, [
    '经期：8月28⁠日–9月1⁠日，整段 5 天，本月 1 天，经量 量多，痛经'
  ])
})

test('buildMonthlyRecap treats a middle month of a three-month period as continued from last month', () => {
  const spanning = period('2026-08-28', '2026-10-02')
  const september = insights.buildMonthlyRecap({
    year: 2026,
    month: 8,
    periods: [spanning]
  })

  assert.equal(september.periodSummary, '本月 30 天')
  assert.equal(september.copyText.includes('从上月延续'), false)
  assert.deepEqual(september.highlights, [
    '经期：8月28⁠日–10月2⁠日，整段 36 天，本月 30 天'
  ])
})

test('buildMonthlyRecap ignores impossible dates before deriving counts and highlights', () => {
  const recap = insights.buildMonthlyRecap({
    year: 2026,
    month: 7,
    periods: [
      {
        startDate: '2026-08-32',
        endDate: '2026-09-02',
        duration: 2,
        flow: 'heavy'
      },
      {
        startDate: '2026-08-09',
        endDate: '2026-08-32',
        duration: 5,
        flow: 'normal'
      },
      period('2026-08-20', '2026-08-22')
    ],
    memories: [
      { date: '2026-08-32', note: '错误日期' },
      { date: '2026-08-21', note: '有效记忆' }
    ]
  })

  assert.equal(recap.periodSummary, '本月记录了 1 次经期，共 3 天')
  assert.equal(recap.memorySummary, '留下 1 条欢乐时光')
  assert.deepEqual(recap.highlights, [
    '经期：8月20⁠日–8月22⁠日，3 天',
    '欢乐时光：8月21⁠日，日期打点'
  ])
  assert.doesNotMatch(recap.copyText, /错误日期|有效记忆|未写正文/)
})

test('buildMonthlyRecap lists every single-day memory as 日期打点 without repeating 欢乐时光 or showing 未写正文', () => {
  const recap = insights.buildMonthlyRecap({
    year: 2026,
    month: 5,
    periods: [],
    memories: [
      { date: '2026-06-01' },
      { date: '2026-06-07', note: '' },
      { date: '2026-06-13', note: '   ' },
      { date: '2026-06-20', note: '遗留旧正文' },
      { date: '2026-06-28' }
    ]
  })

  assert.equal(recap.periodSummary, '本月暂无经期记录')
  assert.equal(recap.memorySummary, '留下 5 条欢乐时光')
  assert.deepEqual(recap.highlights, [
    '欢乐时光：6月1⁠日，日期打点',
    '欢乐时光：6月7⁠日，日期打点',
    '欢乐时光：6月13⁠日，日期打点',
    '欢乐时光：6月20⁠日，日期打点',
    '欢乐时光：6月28⁠日，日期打点'
  ])
  assert.equal(recap.highlights.some(line => line.endsWith('，欢乐时光')), false)
  assert.equal(recap.copyText.includes('特别日子'), false)
  assert.equal(recap.copyText.includes('未写正文'), false)
  assert.equal(recap.copyText.includes('遗留旧正文'), false)
  assert.equal(recap.copyText.includes('欢乐时光；欢乐时光'), false)
})

test('buildMonthlyRecap keeps every memory date marker in input order and ignores legacy notes', () => {
  const recap = insights.buildMonthlyRecap({
    year: 2026,
    month: 5,
    periods: [],
    memories: [
      { date: '2026-06-01', note: '散步' },
      { date: '2026-06-07' },
      { date: '2026-06-13', note: '看电影' },
      { date: '2026-06-20', note: '散步' },
      { date: '2026-06-28', note: '   ' }
    ]
  })

  assert.deepEqual(recap.highlights, [
    '欢乐时光：6月1⁠日，日期打点',
    '欢乐时光：6月7⁠日，日期打点',
    '欢乐时光：6月13⁠日，日期打点',
    '欢乐时光：6月20⁠日，日期打点',
    '欢乐时光：6月28⁠日，日期打点'
  ])
  assert.equal(recap.copyText.includes('特别日子'), false)
  assert.doesNotMatch(recap.copyText, /散步|看电影|未写正文/)
})

test('buildMonthlyRecap derives chronological same-day sequence labels without notes or 未写正文 and recomputes when count changes', () => {
  const nbsp = String.fromCharCode(0x00a0)
  const three = [
    { date: '2026-06-20', note: '  ' },
    { date: '2026-06-12', note: '午后散步' },
    { date: '2026-06-12', note: '   ' },
    { date: '2026-06-12', note: '' },
    { date: '2026-06-03', note: '海边' }
  ]
  const recapThree = insights.buildMonthlyRecap({
    year: 2026, month: 5, today: '2026-06-22', periods: [], memories: three
  })
  assert.deepEqual(recapThree.highlightItems.map(({ dateBadge, summary, text }) => ({ dateBadge, summary, text })), [
    { dateBadge: '6月20⁠日', summary: '日期打点', text: '欢乐时光：6月20⁠日，日期打点' },
    { dateBadge: '6月12⁠日', summary: `第 1${nbsp}次`, text: `欢乐时光：6月12⁠日，第 1${nbsp}次` },
    { dateBadge: '6月12⁠日', summary: `第 2${nbsp}次`, text: `欢乐时光：6月12⁠日，第 2${nbsp}次` },
    { dateBadge: '6月12⁠日', summary: `第 3${nbsp}次`, text: `欢乐时光：6月12⁠日，第 3${nbsp}次` },
    { dateBadge: '6月3⁠日', summary: '日期打点', text: '欢乐时光：6月3⁠日，日期打点' }
  ])
  assert.doesNotMatch(recapThree.copyText, /午后散步|海边|未写正文/)

  const recapTwo = insights.buildMonthlyRecap({
    year: 2026, month: 5, today: '2026-06-22', periods: [], memories: [three[2], three[3]]
  })
  assert.deepEqual(recapTwo.highlights, [
    `欢乐时光：6月12⁠日，第 1${nbsp}次`,
    `欢乐时光：6月12⁠日，第 2${nbsp}次`
  ])

  const recapOne = insights.buildMonthlyRecap({
    year: 2026, month: 5, today: '2026-06-22', periods: [], memories: [three[3]]
  })
  assert.deepEqual(recapOne.highlights, ['欢乐时光：6月12⁠日，日期打点'])
})

test('buildMonthlyRecap gives duplicate highlight text unique render keys', () => {
  const recap = insights.buildMonthlyRecap({
    year: 2026,
    month: 7,
    periods: [
      period('2026-08-09', '2026-08-09'),
      period('2026-08-09', '2026-08-09')
    ],
    memories: []
  })

  assert.deepEqual(recap.highlights, [
    '经期：8月9⁠日–8月9⁠日，1 天',
    '经期：8月9⁠日–8月9⁠日，1 天'
  ])
  assert.deepEqual(recap.highlightItems, [
    {
      key: 'recap:0',
      kind: 'period',
      text: '经期：8月9⁠日–8月9⁠日，1 天',
      dateBadge: '8月9⁠日–8月9⁠日',
      summary: '1 天'
    },
    {
      key: 'recap:1',
      kind: 'period',
      text: '经期：8月9⁠日–8月9⁠日，1 天',
      dateBadge: '8月9⁠日–8月9⁠日',
      summary: '1 天'
    }
  ])
})

test('calendarInsights does not expose marker semantics outside home calendar state', () => {
  assert.equal('CALENDAR_LEGEND_ITEMS' in insights, false)
  assert.equal('buildDayMeanings' in insights, false)
})

test('buildMonthlyRecap states an ongoing period as start-through-today without inventing a duration', () => {
  const recap = insights.buildMonthlyRecap({
    year: 2026,
    month: 8,
    periods: [
      { startDate: '2026-09-20', endDate: '', status: 'ongoing', flow: 'heavy' }
    ],
    memories: [],
    prediction: null,
    today: '2026-09-24'
  })

  // 进行中：区间写到今天并说明进行中，只报本月天数，不写「整段 N 天」
  assert.deepEqual(recap.highlights, ['经期：9月20⁠日–9月24⁠日，进行中，本月 5 天，经量 量多'])
  assert.equal(recap.periodSummary, '本月记录了 1 次经期，共 5 天')
})

test('buildMonthlyRecap states an unknown-end period as its known start day only', () => {
  const recap = insights.buildMonthlyRecap({
    year: 2026,
    month: 7,
    periods: [
      { startDate: '2026-08-12', endDate: '', status: 'unknown-end' }
    ],
    memories: [],
    prediction: null,
    today: '2026-09-24'
  })

  // 结束日期不详：只写已知开始日与状态，不发明时长或区间
  assert.deepEqual(recap.highlights, ['经期：8月12⁠日，结束日期不详'])
  assert.equal(recap.periodSummary, '本月记录了 1 次经期，共 1 天')
})

test('buildMonthlyRecap keeps completed precision separate from ongoing and unknown-end records', () => {
  const recap = insights.buildMonthlyRecap({
    year: 2026,
    month: 8,
    periods: [
      period('2026-09-02', '2026-09-06'),
      { startDate: '2026-09-10', endDate: '', status: 'unknown-end', duration: 9 },
      { startDate: '2026-09-20', endDate: '', status: 'ongoing', duration: 9 }
    ],
    memories: [],
    prediction: null,
    today: '2026-09-24'
  })

  // 同月三种状态各说各的事实：已完成写精确时长，不详只写开始日，进行中只写本月天数
  assert.deepEqual(recap.highlights, [
    '经期：9月2⁠日–9月6⁠日，5 天',
    '经期：9月10⁠日，结束日期不详',
    '经期：9月20⁠日–9月24⁠日，进行中，本月 5 天'
  ])
  // 存库的 9 天时长没有从任何未完成记录漏进文案
  assert.equal(recap.copyText.includes('9 天'), false)
  assert.equal(recap.highlights.some(line => line.includes('整段')), false)
  assert.equal(recap.periodSummary, '本月记录了 3 次经期，共 11 天')
})

test('buildMonthlyRecap period highlights omit legacy note and author across all three statuses', () => {
  const recap = insights.buildMonthlyRecap({
    year: 2026,
    month: 8,
    periods: [
      { startDate: '2026-09-02', endDate: '2026-09-06', status: 'known-end', flow: 'heavy', symptoms: ['cramps'], note: '已完成旧备注', createdByMe: true },
      { startDate: '2026-09-10', endDate: '', status: 'unknown-end', flow: 'light', note: '不详旧备注', createdByMe: false },
      { startDate: '2026-09-20', endDate: '', status: 'ongoing', symptoms: ['tired'], note: '进行中旧备注', createdByMe: false }
    ],
    memories: [],
    prediction: null,
    today: '2026-09-24'
  })

  assert.deepEqual(recap.highlights, [
    '经期：9月2⁠日–9月6⁠日，5 天，经量 量多，痛经',
    '经期：9月10⁠日，结束日期不详，经量 量少',
    '经期：9月20⁠日–9月24⁠日，进行中，本月 5 天，疲惫'
  ])
  assert.doesNotMatch(JSON.stringify(recap), /已完成旧备注|不详旧备注|进行中旧备注|我记的|TA 记的|createdByMe/)
})

test('prediction explanation states where the predicted duration comes from', () => {
  // 默认档：没有已完成时长，不把五天默认说成已知平均
  const defaulted = insights.buildPredictionExplanation(
    cycle.predictNextPeriod([
      { startDate: '2026-06-01', endDate: '', status: 'unknown-end', duration: 9 },
      { startDate: '2026-06-29', endDate: '', status: 'unknown-end', duration: 9 }
    ]), [], { today: '2026-07-27' }
  )
  assert.deepEqual(defaulted.lines, [
    '参考最近 1 次有效周期',
    '平均周期 28 天，经期时长暂无已知记录，先按默认 5 天估',
    '记录还不多，仅供参考',
    '根据记录估算，不是医疗建议'
  ])
  assert.equal(defaulted.lines.some(line => line.includes('平均持续') || line.includes('通常持续') || line.includes('中位数')), false)
})

test('prediction explanation states 通常持续 median basis for 4, 4, 7 days and recent-6 window without mutating inputs', () => {
  const threePeriods = [
    period('2026-04-01', '2026-04-04'), // 4 days
    period('2026-04-29', '2026-05-02'), // 4 days
    period('2026-05-27', '2026-06-02')  // 7 days
  ]
  const snapshotThree = structuredClone(threePeriods)
  const predictionThree = cycle.predictNextPeriod(threePeriods, { today: '2026-06-15' })
  const explanationThree = insights.buildPredictionExplanation(predictionThree, threePeriods, { today: '2026-06-15' })

  assert.equal(predictionThree.canPredict, true)
  assert.equal(predictionThree.usedCycleCount, 2)
  assert.equal(predictionThree.avgCycle, 28)
  assert.equal(predictionThree.avgDuration, 4)
  assert.equal(predictionThree.durationSource, 'history')
  assert.equal(predictionThree.nextStart, '2026-06-24')
  assert.equal(predictionThree.nextEnd, '2026-06-27')
  assert.equal(predictionThree.rangeStart, '2026-06-23')
  assert.equal(predictionThree.rangeEnd, '2026-06-25')
  assert.equal(explanationThree.summary, '预计 6月24⁠日 开始，\n前后 1 天是可能开始的窗口')
  assert.deepEqual(explanationThree.lines, [
    '参考最近 2 次有效周期',
    '平均周期 28 天，通常持续 4 天（按最近最多 6 次已完成记录中位数）',
    '记录还不多，仅供参考',
    '根据记录估算，不是医疗建议'
  ])
  assert.equal(explanationThree.lines.some(line => line.includes('平均持续')), false)
  assert.deepEqual(threePeriods, snapshotThree)

  // 7 次已完成记录（10, 3, 3, 3, 5, 8, 8）加未完成记录：仅取最近 6 次已完成时长中位数 4，且保留起止与窗口
  const sevenPeriods = [
    period('2026-01-01', '2026-01-10'), // 10 days (older than recent 6)
    period('2026-01-29', '2026-01-31'), // 3 days
    period('2026-02-26', '2026-02-28'), // 3 days
    period('2026-03-26', '2026-03-28'), // 3 days
    period('2026-04-23', '2026-04-27'), // 5 days
    period('2026-05-21', '2026-05-28'), // 8 days
    period('2026-06-18', '2026-06-25'), // 8 days
    { startDate: '2026-07-16', endDate: '', status: 'unknown-end', duration: 99 },
    { startDate: '2026-08-13', endDate: '', status: 'ongoing', duration: 99 }
  ]
  const snapshotSeven = structuredClone(sevenPeriods)
  const predictionSeven = cycle.predictNextPeriod(sevenPeriods, { today: '2026-08-15' })
  const explanationSeven = insights.buildPredictionExplanation(predictionSeven, sevenPeriods, { today: '2026-08-15' })

  assert.equal(predictionSeven.canPredict, true)
  assert.equal(predictionSeven.usedCycleCount, 6)
  assert.equal(predictionSeven.avgCycle, 28)
  assert.equal(predictionSeven.avgDuration, 4)
  assert.equal(predictionSeven.durationSource, 'history')
  assert.equal(predictionSeven.nextStart, '2026-09-10')
  assert.equal(predictionSeven.nextEnd, '2026-09-13')
  assert.equal(predictionSeven.rangeStart, '2026-09-09')
  assert.equal(predictionSeven.rangeEnd, '2026-09-11')
  assert.equal(explanationSeven.summary, '预计 9月10⁠日 开始，\n前后 1 天是可能开始的窗口')
  assert.deepEqual(explanationSeven.lines, [
    '参考最近 6 次有效周期',
    '平均周期 28 天，通常持续 4 天（按最近最多 6 次已完成记录中位数）',
    '最近几次很规律，估得比较准',
    '根据记录估算，不是医疗建议'
  ])
  assert.deepEqual(sevenPeriods, snapshotSeven)
})

test('buildMonthlyRecap deduplicates overlapping periods within the same month by date union', () => {
  const recap = insights.buildMonthlyRecap({
    year: 2026,
    month: 5,
    today: '2026-06-22',
    periods: [
      period('2026-06-01', '2026-06-05'),
      period('2026-06-03', '2026-06-07')
    ],
    memories: []
  })

  // 6月1–5日与6月3–7日交叠 3 天，并集共 7 天，各条明细仍保留自身时长
  assert.equal(recap.periodDays, 7)
  assert.equal(recap.periodCaption, '经期 2 次，共 7 天')
  assert.equal(recap.periodSummary, '本月记录了 2 次经期，共 7 天')
  assert.deepEqual(recap.highlights, [
    '经期：6月1⁠日–6月5⁠日，5 天',
    '经期：6月3⁠日–6月7⁠日，5 天'
  ])
})

test('buildMonthlyRecap derives copyLabel, copyScopeHint and copyAriaLabel truthfully against copyText across all sync and content combinations', () => {
  const richPeriod = {
    startDate: '2026-06-01',
    endDate: '2026-06-05',
    duration: 5,
    flow: 'heavy',
    symptoms: ['cramps', 'tired']
  }
  const richMemories = [
    { date: '2026-06-20', note: '傍晚一起看了海边的落日。' },
    { date: '2026-06-12', note: '一起做了手擀面。' },
    { date: '2026-06-12', note: '饭后散步，遇到一只猫。' },
    { date: '2026-06-03', note: '屏外末条正文：把窗边的薄荷换了个盆。' }
  ]

  const cases = [
    // Both synced (4 content combinations)
    {
      name: 'both synced with period and memories',
      periodsSynced: true, memoriesSynced: true,
      periods: [richPeriod], memories: richMemories,
      copyLabel: '复制整月小结',
      copyScopeHint: '含经期明细和欢乐时光打点',
      expectPeriodLine: true, expectMemoryLine: true
    },
    {
      name: 'both synced with period only',
      periodsSynced: true, memoriesSynced: true,
      periods: [richPeriod], memories: [],
      copyLabel: '复制整月小结',
      copyScopeHint: '含经期明细',
      expectPeriodLine: true, expectMemoryLine: false
    },
    {
      name: 'both synced with memories only',
      periodsSynced: true, memoriesSynced: true,
      periods: [], memories: richMemories,
      copyLabel: '复制整月小结',
      copyScopeHint: '含欢乐时光打点',
      expectPeriodLine: false, expectMemoryLine: true
    },
    {
      name: 'both synced with neither',
      periodsSynced: true, memoriesSynced: true,
      periods: [], memories: [],
      copyLabel: '复制整月小结',
      copyScopeHint: '仅含本月汇总',
      expectPeriodLine: false, expectMemoryLine: false
    },
    // Periods synced, memories unsynced (all 4 combinations including local unsynced markers)
    {
      name: 'memories unsynced with synced periods only',
      periodsSynced: true, memoriesSynced: false,
      periods: [richPeriod], memories: [],
      copyLabel: '复制已知小结',
      copyScopeHint: '含经期明细，欢乐时光未同步',
      expectPeriodLine: true, expectMemoryLine: false
    },
    {
      name: 'memories unsynced with zero synced periods',
      periodsSynced: true, memoriesSynced: false,
      periods: [], memories: [],
      copyLabel: '复制已知小结',
      copyScopeHint: '仅含已知经期汇总，欢乐时光未同步',
      expectPeriodLine: false, expectMemoryLine: false
    },
    {
      name: 'memories unsynced with synced periods and local memory',
      periodsSynced: true, memoriesSynced: false,
      periods: [richPeriod], memories: [richMemories[3]],
      copyLabel: '复制已知小结',
      copyScopeHint: '含经期明细和已知欢乐时光打点，欢乐时光未同步',
      expectPeriodLine: true, expectMemoryLine: true
    },
    {
      name: 'memories unsynced with zero synced periods and local memory',
      periodsSynced: true, memoriesSynced: false,
      periods: [], memories: [richMemories[3]],
      copyLabel: '复制已知小结',
      copyScopeHint: '含已知欢乐时光打点，欢乐时光未同步',
      expectPeriodLine: false, expectMemoryLine: true
    },
    // Periods unsynced, memories synced (all 4 combinations including local unsynced periods)
    {
      name: 'periods unsynced with synced memories only',
      periodsSynced: false, memoriesSynced: true,
      periods: [], memories: richMemories,
      copyLabel: '复制已知小结',
      copyScopeHint: '含欢乐时光打点，经期未同步',
      expectPeriodLine: false, expectMemoryLine: true
    },
    {
      name: 'periods unsynced with zero synced memories',
      periodsSynced: false, memoriesSynced: true,
      periods: [], memories: [],
      copyLabel: '复制已知小结',
      copyScopeHint: '仅含已知欢乐时光汇总，经期未同步',
      expectPeriodLine: false, expectMemoryLine: false
    },
    {
      name: 'periods unsynced with local period and synced memories',
      periodsSynced: false, memoriesSynced: true,
      periods: [richPeriod], memories: richMemories,
      copyLabel: '复制已知小结',
      copyScopeHint: '含已知经期明细和欢乐时光打点，经期未同步',
      expectPeriodLine: true, expectMemoryLine: true
    },
    {
      name: 'periods unsynced with local period and zero synced memories',
      periodsSynced: false, memoriesSynced: true,
      periods: [richPeriod], memories: [],
      copyLabel: '复制已知小结',
      copyScopeHint: '含已知经期明细，经期未同步',
      expectPeriodLine: true, expectMemoryLine: false
    },
    // Neither synced (all 4 combinations)
    {
      name: 'neither synced with no local records',
      periodsSynced: false, memoriesSynced: false,
      periods: [], memories: [],
      copyLabel: '复制已知小结',
      copyScopeHint: '经期和欢乐时光未同步，仅含同步状态',
      expectPeriodLine: false, expectMemoryLine: false
    },
    {
      name: 'neither synced with local period only',
      periodsSynced: false, memoriesSynced: false,
      periods: [richPeriod], memories: [],
      copyLabel: '复制已知小结',
      copyScopeHint: '含已知经期明细，经期和欢乐时光未同步',
      expectPeriodLine: true, expectMemoryLine: false
    },
    {
      name: 'neither synced with local memory only',
      periodsSynced: false, memoriesSynced: false,
      periods: [], memories: [richMemories[3]],
      copyLabel: '复制已知小结',
      copyScopeHint: '含已知欢乐时光打点，经期和欢乐时光未同步',
      expectPeriodLine: false, expectMemoryLine: true
    },
    {
      name: 'neither synced with both local period and local memory',
      periodsSynced: false, memoriesSynced: false,
      periods: [richPeriod], memories: [richMemories[3]],
      copyLabel: '复制已知小结',
      copyScopeHint: '含已知经期明细和欢乐时光打点，经期和欢乐时光未同步',
      expectPeriodLine: true, expectMemoryLine: true
    }
  ]

  for (const item of cases) {
    const recap = insights.buildMonthlyRecap({
      year: 2026,
      month: 5,
      today: '2026-06-22',
      periods: item.periods,
      memories: item.memories,
      periodsSynced: item.periodsSynced,
      memoriesSynced: item.memoriesSynced
    })
    assert.equal(recap.copyLabel, item.copyLabel, `${item.name}: copyLabel`)
    assert.equal(recap.copyScopeHint, item.copyScopeHint, `${item.name}: copyScopeHint`)
    assert.equal(recap.copyAriaLabel, `${item.copyLabel}，${item.copyScopeHint}`, `${item.name}: copyAriaLabel`)
    assert.equal(recap.copyScopeHint.includes('正文'), false, `${item.name}: copyScopeHint never mentions 正文`)
    assert.equal(recap.copyAriaLabel.includes('正文'), false, `${item.name}: copyAriaLabel never mentions 正文`)

    const copyLines = recap.copyText.split('\n')
    const hasPeriodInCopy = copyLines.some(line => line.startsWith('经期：'))
    const hasMemoryInCopy = copyLines.some(line => line.startsWith('欢乐时光：'))
    assert.equal(hasPeriodInCopy, item.expectPeriodLine, `${item.name}: copyText period detail presence`)
    assert.equal(hasMemoryInCopy, item.expectMemoryLine, `${item.name}: copyText memory detail presence`)
    assert.equal(recap.copyScopeHint.includes('经期明细'), hasPeriodInCopy, `${item.name}: scope hint discloses period details iff present`)
    assert.equal(recap.copyScopeHint.includes('欢乐时光打点'), hasMemoryInCopy, `${item.name}: scope hint discloses memory markers iff present`)

    if (item.expectPeriodLine) {
      assert.match(recap.copyText, /经量 量多/, `${item.name}: copyText includes flow`)
      assert.match(recap.copyText, /痛经、疲惫/, `${item.name}: copyText includes symptoms`)
    }
    if (item.expectMemoryLine) {
      assert.match(recap.copyText, /欢乐时光：6月3⁠日，日期打点/, `${item.name}: copyText includes off-screen memory date marker`)
      assert.doesNotMatch(recap.copyText, /屏外末条正文|海边的落日|手擀面|遇到一只猫|未写正文/, `${item.name}: copyText omits legacy notes`)
    }
    if (!item.periodsSynced) {
      assert.match(recap.copyScopeHint, /经期(?:和欢乐时光)?未同步/, `${item.name}: discloses unsynced periods`)
      assert.match(recap.copyText, /本月经期未同步/, `${item.name}: copyText states unsynced periods`)
      assert.match(recap.copyText, /经期未同步，暂不预测/, `${item.name}: copyText suppresses prediction`)
    }
    if (!item.memoriesSynced) {
      assert.match(recap.copyScopeHint, /欢乐时光未同步/, `${item.name}: discloses unsynced memories`)
      assert.match(recap.copyText, /本月欢乐时光未同步/, `${item.name}: copyText states unsynced memories`)
    }
  }
})

function period(startDate, endDate) {
  return {
    startDate,
    endDate,
    duration: daysBetween(startDate, endDate) + 1
  }
}

function daysBetween(startDate, endDate) {
  const start = parseDate(startDate)
  const end = parseDate(endDate)
  return Math.round((end - start) / (24 * 60 * 60 * 1000))
}

function parseDate(dateStr) {
  const [year, month, day] = dateStr.split('-').map(Number)
  return new Date(year, month - 1, day)
}
