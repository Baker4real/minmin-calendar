const assert = require('node:assert/strict')
const net = require('node:net')
const { once } = require('node:events')
const test = require('node:test')

test('automator preflight distinguishes a listening port from a closed port', async () => {
  const { probeEndpoint } = await import('./tools/devtoolsPreflight.mjs')
  const server = net.createServer(socket => socket.end())
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const endpoint = `ws://127.0.0.1:${server.address().port}`
  try { await probeEndpoint(endpoint) }
  finally { await new Promise(resolve => server.close(resolve)) }
  await assert.rejects(probeEndpoint(endpoint), /ECONNREFUSED/)
  assert.throws(() => probeEndpoint('ws://example.com:9420'), /local/)
})

test('loaded-config preflight reaches the state reader without an undefined dependency', async () => {
  const { checkLoadedConfig } = await import('./tools/devtoolsPreflight.mjs')
  const { result } = checkLoadedConfig('D:/nonexistent-minmin-calendar-ide')
  assert.equal(result.name, 'DevTools loaded project.config.json')
  assert.equal(result.skipped, true)
})

test('preflight fails while the project window is minimized, because captures fail then even with CLI and automator up', async () => {
  const { projectWindowResult } = await import('./tools/devtoolsPreflight.mjs')
  assert.deepEqual(projectWindowResult('50236\tFalse\r\n', 'minmin-calendar'), { name: 'DevTools project window', ok: true })
  assert.deepEqual(projectWindowResult('DESKTOP_WINDOWS\t5\r\n50236\tFalse\r\n', 'minmin-calendar'), { name: 'DevTools project window', ok: true })
  const minimized = projectWindowResult('DESKTOP_WINDOWS\t5\r\n50236\tTrue\r\n', 'minmin-calendar')
  assert.equal(minimized.ok, false)
  assert.match(minimized.error, /minimized \(pid 50236\)/)
  const missing = projectWindowResult('DESKTOP_WINDOWS\t5\r\n', 'minmin-calendar')
  assert.equal(missing.skipped, true)
  assert.match(missing.error, /no DevTools window titled minmin-calendar/)
  assert.equal(projectWindowResult('', 'minmin-calendar').skipped, true)
  const headless = projectWindowResult('DESKTOP_WINDOWS\t0\r\n', 'minmin-calendar')
  assert.equal(headless.skipped, true)
  assert.match(headless.error, /shell-cannot-observe-desktop/)
})

test('CLI islogin retries once on transient exit 4294967295 and fails immediately on non-transient errors', async () => {
  const { checkLogin } = await import('./tools/devtoolsPreflight.mjs')
  let calls = 0
  const recovered = await checkLogin('C:/fake-ide', {
    async runCli() {
      calls += 1
      return calls === 1
        ? { status: 'failed', exitCode: 4294967295, output: '' }
        : { status: 'ok', exitCode: 0, output: '{"login":true}' }
    },
  })
  assert.equal(calls, 2)
  assert.match(recovered.note, /recovered on retry after exit 4294967295/)

  let twice = 0
  await assert.rejects(
    checkLogin('C:/fake-ide', {
      async runCli() {
        twice += 1
        return { status: 'failed', exitCode: 4294967295, output: '' }
      },
    }),
    /after retry from 4294967295/
  )
  assert.equal(twice, 2)

  let nonTransient = 0
  await assert.rejects(
    checkLogin('C:/fake-ide', {
      async runCli() {
        nonTransient += 1
        return { status: 'failed', exitCode: 10, output: '{"login":false}' }
      },
    }),
    /exit 10/
  )
  assert.equal(nonTransient, 1)
})

test('preflight fails when the latest app launch loaded no page, because page logic stays dead until the next compile', async () => {
  const { launchResult } = await import('./tools/devtoolsPreflight.mjs')
  const launchedAt = new Date(2026, 10, 7, 20, 27, 24)
  const minuteLater = launchedAt.getTime() + 60000
  const none = { page: null, pages: [], pageCodeRan: false }
  assert.deepEqual(launchResult([{ at: new Date(2026, 10, 7, 20, 27, 20), ...none }, { at: launchedAt, page: 'pages/bind/bind', pages: ['pages/bind/bind'], pageCodeRan: true }], minuteLater), {
    name: 'Latest app launch loaded a page', ok: true, note: 'pages/bind/bind, launched 2026-11-07 20:27:24',
  })
  const noPage = launchResult([{ at: launchedAt, ...none }], minuteLater)
  assert.equal(noPage.ok, false)
  assert.match(noPage.error, /launched 2026-11-07 20:27:24 without loading a page; click 编译/)
  assert.equal(launchResult([{ at: launchedAt, ...none }], launchedAt.getTime() + 2000).skipped, true)
  assert.equal(launchResult([]).skipped, true)
})

test('preflight fails when the first page logged onLoad but its code never ran, because a page that failed to register still logs onLoad', async () => {
  const { launchResult } = await import('./tools/devtoolsPreflight.mjs')
  const at = new Date(2026, 10, 8, 23, 30, 31)
  const dead = launchResult([{ at, page: 'pages/bind/bind', pages: ['pages/bind/bind'], pageCodeRan: false }], at.getTime() + 60000)
  assert.equal(dead.ok, false)
  assert.match(dead.error, /launched 2026-11-08 23:30:31: pages\/bind\/bind logged onLoad but its page code never ran/)
  assert.match(dead.error, /close and reopen the project in DevTools/)
})

test('preflight wires recent-launch details only into failed launch reports', async () => {
  const { failedLaunchLines, launchLines } = await import('./tools/devtoolsPreflight.mjs')
  const launches = [{ at: new Date(2026, 10, 8, 22, 9, 0), page: null, pages: [], pageCodeRan: false }]
  assert.deepEqual(failedLaunchLines({ ok: false }, launches), launchLines(launches))
  assert.deepEqual(failedLaunchLines({ ok: true }, launches), [])
})

test('a failing launch check lists the recent launches with the pages each one reached', async () => {
  const { launchLines } = await import('./tools/devtoolsPreflight.mjs')
  assert.deepEqual(launchLines([
    { at: new Date(2026, 10, 8, 18, 29, 0), page: 'pages/bind/bind', pages: ['pages/bind/bind'], pageCodeRan: true },
    { at: new Date(2026, 10, 8, 18, 29, 46), page: 'pages/bind/bind', pages: ['pages/bind/bind', 'pages/bind/bind', 'pages/index/index'], pageCodeRan: true },
    { at: new Date(2026, 10, 8, 22, 8, 43), page: 'pages/bind/bind', pages: ['pages/bind/bind'], pageCodeRan: false },
    { at: new Date(2026, 10, 8, 22, 9, 0), page: null, pages: [], pageCodeRan: false },
  ], 3), [
    '2026-11-08 18:29:46 pages/bind/bind > pages/index/index',
    '2026-11-08 22:08:43 pages/bind/bind (page code never ran)',
    '2026-11-08 22:09:00 no page loaded',
  ])
})

test('Windows TCP excluded port range parser handles English and Chinese netsh output and boundary ports', async () => {
  const { parseWindowsExcludedPortRanges, findExcludedPortRange, formatAutomatorProbeError } = await import('./tools/devtoolsPreflight.mjs')
  const englishNetsh = [
    '',
    'Protocol tcp Port Exclusion Ranges',
    '',
    'Start Port    End Port',
    '----------    --------',
    '      1455        1455     *',
    '      9356        9455',
    '     50000       50059     *',
    '',
    '* - Administered port exclusions.',
  ].join('\r\n')
  const chineseNetsh = [
    '协议 tcp 端口排除范围',
    '',
    '开始端口    结束端口',
    '----------    --------',
    '      9373        9472',
  ].join('\r\n')

  const enRanges = parseWindowsExcludedPortRanges(englishNetsh)
  assert.deepEqual(enRanges, [
    { start: 1455, end: 1455, administered: true },
    { start: 9356, end: 9455, administered: false },
    { start: 50000, end: 50059, administered: true },
  ])
  assert.deepEqual(parseWindowsExcludedPortRanges(chineseNetsh), [
    { start: 9373, end: 9472, administered: false },
  ])

  assert.deepEqual(findExcludedPortRange(9356, enRanges), { start: 9356, end: 9455, administered: false })
  assert.deepEqual(findExcludedPortRange(9420, enRanges), { start: 9356, end: 9455, administered: false })
  assert.deepEqual(findExcludedPortRange(9455, enRanges), { start: 9356, end: 9455, administered: false })
  assert.equal(findExcludedPortRange(9355, enRanges), null)
  assert.equal(findExcludedPortRange(9456, enRanges), null)
  assert.equal(findExcludedPortRange(15080, enRanges), null)

  const excludedMsg = formatAutomatorProbeError('ws://127.0.0.1:9420', new Error('connect ECONNREFUSED 127.0.0.1:9420'), {
    checkExcluded: port => findExcludedPortRange(port, enRanges),
  })
  assert.match(excludedMsg, /ECONNREFUSED 127\.0\.0\.1:9420/)
  assert.match(excludedMsg, /Windows TCP excluded port range 9356-9455/)
  assert.match(excludedMsg, /15080/)

  const normalMsg = formatAutomatorProbeError('ws://127.0.0.1:15080', new Error('connect ECONNREFUSED 127.0.0.1:15080'), {
    checkExcluded: port => findExcludedPortRange(port, enRanges),
  })
  assert.equal(normalMsg, 'connect ECONNREFUSED 127.0.0.1:15080')
})
