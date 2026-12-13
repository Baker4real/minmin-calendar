import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { withStandin } from './devtoolsStandin.mjs'
import { fingerprintRuntimeSources } from './captureEvidence.mjs'

const HOME = 'pages/index/index'
const RECORDS = 'pages/period/period'
const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const READY_RUNS = 5
const SEGMENT_RUNS = 10
const LIMITS = { readyMs: 1500, segmentMs: 300 }
const elapsed = started => Number(process.hrtime.bigint() - started) / 1e6
const round = value => Math.round(value * 100) / 100

export function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  if (!sorted.length) return 0
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

export function shouldLazyMount({ readyMs, segmentMs }) {
  return readyMs > LIMITS.readyMs || segmentMs > LIMITS.segmentMs
}

export function performanceDecision(metrics, mountMode = 'eager') {
  if (!shouldLazyMount(metrics)) return 'keep-mounted'
  return mountMode === 'lazy' ? 'lazy-mounted-above-threshold' : 'lazy-mount-required'
}

function monthDate(today, monthOffset, day) {
  const [year, month] = today.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1 - monthOffset, day))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
}

function addDays(dateString, offset) {
  const [year, month, day] = dateString.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day + offset))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
}

export function buildRecords(total, today) {
  const periodCount = Math.floor(total * 0.4)
  const memoryCount = total - periodCount
  const periods = Array.from({ length: periodCount }, (_, index) => {
    const startDate = monthDate(today, index % 24, Math.floor(index / 24) % 20 + 1)
    return {
      _id: `standin-performance-period-${index}`,
      startDate,
      endDate: addDays(startDate, 4),
      status: 'known-end',
      flow: 'normal',
      symptoms: [],
      note: '',
      createdByMe: index % 2 === 0
    }
  })
  const memories = Array.from({ length: memoryCount }, (_, index) => ({
    _id: `standin-performance-memory-${index}`,
    date: monthDate(today, index % 24, Math.floor(index / 24) % 25 + 1),
    note: `构造记录 ${index}`,
    createdByMe: index % 2 === 0
  }))
  return { periods, memories }
}

export function listRequestsSince(log, cursor) {
  if (!log?.length || log.length < cursor || log.some((entry, index) => entry.seq !== index + 1)) {
    throw new Error('incomplete stand-in request log')
  }
  const counts = { periods: 0, memories: 0, total: 0 }
  for (const entry of log.slice(cursor)) {
    if (entry.name !== 'dataOp' || entry.action !== 'list') continue
    counts.total++
    if (entry.collection === 'periods' || entry.collection === 'memories') counts[entry.collection]++
  }
  return counts
}

export function assertSameConditions(first, next) {
  const differences = []
  const firstViewport = first?.viewport || {}
  const nextViewport = next?.viewport || {}
  const viewport = `${nextViewport.width ?? '?'}x${nextViewport.height ?? '?'}`
  if (![nextViewport.width, nextViewport.height].every(value => Number.isFinite(value) && value > 0)) {
    differences.push(`viewport=${viewport}`)
  } else if (nextViewport.width !== firstViewport.width || nextViewport.height !== firstViewport.height) {
    differences.push(`viewport ${firstViewport.width ?? '?'}x${firstViewport.height ?? '?'} -> ${viewport}`)
  }
  if (!first?.today || !next?.today) differences.push('today missing')
  else if (first.today !== next.today) differences.push('today changed')
  if (first?.runtime?.status !== 'confirmed' || next?.runtime?.status !== 'confirmed') {
    differences.push('runtime.status unconfirmed')
  }
  for (const key of ['nonce', 'sourceFingerprint', 'projectPath', 'wsPort']) {
    const before = first?.runtime?.[key]
    const after = next?.runtime?.[key]
    if (!after) differences.push(`runtime.${key}=missing`)
    else if (before !== after) differences.push(`runtime.${key} changed`)
  }
  if (differences.length) throw new Error(`missing or inconsistent record performance conditions: ${differences.join('; ')}`)
}

export function assertRecordSample(data, fixture) {
  const months = data.periodGroups.flatMap(year => year.months)
  const count = groups => groups.reduce((sum, group) => sum + group.records.length, 0)
  if (data.segment !== 'period' || data.periodCount !== fixture.periods || data.memoryCount !== fixture.memories ||
      months.length !== fixture.periodMonths || data.memoryGroups.length !== fixture.memoryMonths ||
      count(months) !== fixture.periods || count(data.memoryGroups) !== fixture.memories) {
    throw new Error('record page does not match the performance fixture')
  }
}

async function readViewport(h) {
  const info = await h.call('systemInfo', mp => mp.systemInfo(), 10000)
  return { width: info.windowWidth, height: info.windowHeight }
}

async function readConditions(h) {
  const runtime = await h.confirmLoadedBuild()
  return {
    today: h.today,
    viewport: await readViewport(h),
    runtime: { ...runtime, wsPort: Number(new URL(h.ws).port) }
  }
}

async function measureScale(total, options) {
  const recordsByDate = ({ today }) => buildRecords(total, today)
  const { result, report } = await withStandin({
    ws: options.ws,
    runtimeProof: options.probe,
    outDir: path.join(options.out, `scale-${total}`),
    scenario: { room: 'paired', records: recordsByDate, storage: { recordTabSegment: 'period' }, latencyMs: 0 }
  }, async h => {
    const before = await readConditions(h)
    const { periods, memories } = h.scenario.records
    const fixture = {
      periods: periods.length, memories: memories.length,
      periodMonths: new Set(periods.map(record => record.startDate.slice(0, 7))).size,
      memoryMonths: new Set(memories.map(record => record.date.slice(0, 7))).size
    }
    // The interception proof itself lists periods. Start counting after it, outside each timed interval.
    const initial = (await h.stubLog()).length
    let cursor = initial
    const countPhase = async () => {
      const log = await h.stubLog()
      const counts = listRequestsSince(log, cursor)
      cursor = log.length
      return counts
    }
    const requests = { home: [], ready: [] }
    const ready = []
    for (let run = 0; run < READY_RUNS; run += 1) {
      await h.goto(HOME, { settle: 0 })
      requests.home.push(await countPhase())
      const started = process.hrtime.bigint()
      await h.goto(RECORDS, { waitFor: data => data.hasLoaded === true && data.memoryHasLoaded === true, settle: 0 })
      ready.push(round(elapsed(started)))
      const page = await h.page()
      assertRecordSample(await h.call('check record fixture', () => page.data(), 10000), fixture)
      assertSameConditions(before, { ...before, viewport: await readViewport(h) })
      requests.ready.push(await countPhase())
    }
    const segment = []
    for (let run = 0; run < SEGMENT_RUNS; run += 1) {
      const target = run % 2 === 0 ? 'memory' : 'period'
      const label = target === 'memory' ? '欢乐时光' : '经期'
      const started = process.hrtime.bigint()
      await h.tapText('.segment-option', label, { settle: 0 })
      await h.until(async () => {
        const page = await h.page()
        return (await page.data()).segment === target
      }, 5000, `segment ${target}`)
      segment.push(round(elapsed(started)))
    }
    const after = await readConditions(h)
    assertSameConditions(before, after)
    const log = await h.stubLog()
    requests.segment = listRequestsSince(log, cursor)
    requests.all = listRequestsSince(log, initial)
    return { ready, segment, requests, fixture, before, after }
  })
  if (!report.storageMatches || !report.stubGone) throw new Error(`scale ${total} did not restore the real app`)
  if (report.resetsRecovered) throw new Error(`scale ${total} was interrupted by a stand-in reset`)
  return {
    total,
    ...result,
    readyMedianMs: round(median(result.ready)),
    segmentMedianMs: round(median(result.segment)),
    toMemoryMedianMs: round(median(result.segment.filter((_, i) => i % 2 === 0))),
    toPeriodMedianMs: round(median(result.segment.filter((_, i) => i % 2 === 1))),
    restored: true
  }
}

async function main() {
  const args = { ws: 'ws://127.0.0.1:9420', out: path.join(PROJECT_ROOT, '.scratch', 'record-performance'), 'mount-mode': 'lazy' }
  for (let index = 2; index < process.argv.length; index += 2) {
    args[process.argv[index].replace(/^--/, '')] = process.argv[index + 1]
  }
  args.out = path.resolve(args.out)
  if (!['eager', 'lazy'].includes(args['mount-mode'])) throw new Error('--mount-mode must be eager|lazy')
  if (!args['runtime-proof']) throw new Error('--runtime-proof is required')
  args.probe = JSON.parse(readFileSync(path.resolve(args['runtime-proof']), 'utf8'))
  mkdirSync(args.out, { recursive: true })
  const source = fingerprintRuntimeSources(PROJECT_ROOT)
  const scales = []
  for (const total of [500, 1000]) scales.push(await measureScale(total, args))
  assertSameConditions(scales[0].before, scales[1].before)
  const metrics = {
    readyMs: Math.max(...scales.map(scale => scale.readyMedianMs)),
    segmentMs: Math.max(...scales.map(scale => scale.segmentMedianMs))
  }
  const summary = {
    schemaVersion: 3,
    generatedAt: new Date().toISOString(),
    source,
    conditions: {
      room: 'paired', latencyMs: 0, settleMs: 0, thresholdsMs: LIMITS,
      readyRuns: READY_RUNS, segmentRuns: SEGMENT_RUNS, home: HOME, records: RECORDS,
      ready: 'Time goto after Home (reLaunch, root and hasLoaded && memoryHasLoaded); fixture, viewport and log checks outside timing',
      segment: 'Alternate memory/period from period; time tapText through page.data().segment, including automator, not animation completion',
      requests: 'dataOp:list since interception proof; segment covers all consecutive switches'
    },
    mountMode: args['mount-mode'],
    thresholdExceeded: shouldLazyMount(metrics),
    scales,
    decision: performanceDecision(metrics, args['mount-mode'])
  }
  writeFileSync(path.join(args.out, 'summary.json'), JSON.stringify(summary, null, 2))
  console.log(JSON.stringify(summary))
  if (scales.some(scale => scale.requests.segment.total !== 0)) throw new Error('segment switches sent extra list requests')
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error.message); process.exit(1) })
}
