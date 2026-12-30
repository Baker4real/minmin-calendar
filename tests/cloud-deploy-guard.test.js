const assert = require('node:assert/strict')
const test = require('node:test')

const {
  parseCloudDeployOutput,
  parseCloudDownloadOutput,
  parseCloudInfoStatus,
  waitForCloudFunctionActive
} = require('./tools/cloudDeployGuard.cjs')

test('parseCloudDeployOutput rejects exit-0 Updating failure and partial deploy failures', () => {
  const updatingFailure = [
    '- deploy cloudfunctions',
    '√ [dataOp] cloudfunction dataOp exists in the cloud, will update it',
    '× [dataOp] upload cloud function dataOp - deploy',
    '× deploy cloudfunctions',
    '┌─────────┬─────────┐',
    '│ (index) │ success │',
    '├─────────┼─────────┤',
    '│ dataOp  │ false   │',
    '└─────────┴─────────┘',
    '[error] fail to deploy cloudfunction dataOp : FailedOperation.UpdateFunctionCode 当前函数处于Updating状态'
  ].join('\n')
  const failed = parseCloudDeployOutput(updatingFailure, ['dataOp'])
  assert.equal(failed.ok, false)
  assert.deepEqual(failed.failed, ['dataOp'])
  assert.match(failed.errorSummary, /FailedOperation\.UpdateFunctionCode/)

  const partial = [
    '✔ deploy cloudfunctions',
    '| (index) | success |',
    '| dataOp  | true    |',
    '| login   | false   |'
  ].join('\n')
  const partialRes = parseCloudDeployOutput(partial, ['dataOp', 'login'])
  assert.equal(partialRes.ok, false)
  assert.deepEqual(partialRes.failed, ['login'])

  assert.equal(parseCloudDeployOutput('', ['dataOp']).ok, false)
})

test('parseCloudDeployOutput accepts both Windows and Unix success banners with matching function rows', () => {
  for (const symbol of ['√', '✔']) {
    const okOutput = [
      `${symbol} [dataOp] upload cloud function dataOp - deploy`,
      `${symbol} deploy cloudfunctions`,
      '┌─────────┬─────────┬────────────┬───────────┐',
      '│ (index) │ success │ filesCount │ packSize  │',
      '├─────────┼─────────┼────────────┼───────────┤',
      "│ dataOp  │ true    │ 5          │ '20.6 KB' │",
      '└─────────┴─────────┴────────────┴───────────┘'
    ].join('\n')
    const parsed = parseCloudDeployOutput(okOutput, ['dataOp'])
    assert.equal(parsed.ok, true)
    assert.equal(parsed.results.dataOp.success, true)
    assert.deepEqual(parsed.missing, [])
    assert.deepEqual(parsed.failed, [])
  }
})

test('parseCloudDownloadOutput distinguishes confirmed downloads from Updating/error exits', () => {
  assert.equal(parseCloudDownloadOutput('√ download cloudfunction\n').ok, true)
  assert.equal(parseCloudDownloadOutput('✔ download cloudfunction\n').ok, true)
  const failed = parseCloudDownloadOutput([
    '× download cloud function dataOp',
    '[error] FailedOperation.GetFunctionAddress, 当前函数处于Updating状态'
  ].join('\n'))
  assert.equal(failed.ok, false)
  assert.match(failed.errorSummary, /FailedOperation\.GetFunctionAddress/)
  assert.equal(parseCloudDownloadOutput('').ok, false)
})

test('parseCloudDeployOutput and parseCloudDownloadOutput allow benign IDE already-started handoff preamble', () => {
  const idePreamble = [
    '- initialize',
    '× IDE may already started at port 42895, trying to connect',
    '√ IDE server started successfully, listening on http://127.0.0.1:42895'
  ]
  const downloadOk = parseCloudDownloadOutput([
    ...idePreamble,
    '- download cloudfunction',
    '- fetching cloud env list',
    '√ download cloudfunction'
  ].join('\n'))
  assert.equal(downloadOk.ok, true)

  const deployOk = parseCloudDeployOutput([
    ...idePreamble,
    '- deploy cloudfunctions',
    '√ [dataOp] upload cloud function dataOp - deploy',
    '√ deploy cloudfunctions',
    '┌─────────┬─────────┬────────────┬───────────┐',
    '│ (index) │ success │ filesCount │ packSize  │',
    '├─────────┼─────────┼────────────┼───────────┤',
    "│ dataOp  │ true    │ 5          │ '20.6 KB' │",
    '└─────────┴─────────┴────────────┴───────────┘'
  ].join('\n'), ['dataOp'])
  assert.equal(deployOk.ok, true)

  const stillFailsWithoutRecovery = parseCloudDownloadOutput([
    '- initialize',
    '× IDE may already started at port 42895, trying to connect',
    '√ download cloudfunction'
  ].join('\n'))
  assert.equal(stillFailsWithoutRecovery.ok, false)
})

test('waitForCloudFunctionActive polls past Updating to Active and fails when bounded attempts exhaust', async () => {
  const table = status => [
    '┌─────────┬──────────┬─────────┬───────────────┐',
    '│ (index) │ status   │ timeout │ runtime       │',
    '├─────────┼──────────┼─────────┼───────────────┤',
    `│ dataOp  │ '${status}' │ 3       │ 'Nodejs16.13' │`,
    '└─────────┴──────────┴─────────┴───────────────┘'
  ].join('\n')

  assert.equal(parseCloudInfoStatus(table('Updating'), 'dataOp'), 'Updating')
  assert.equal(parseCloudInfoStatus(table('Active'), 'dataOp'), 'Active')

  const states = ['Updating', 'Updating', 'Active']
  let sleeps = 0
  const ready = await waitForCloudFunctionActive({
    name: 'dataOp',
    queryInfo: async attempt => ({ ok: true, output: table(states[attempt - 1]) }),
    sleep: async () => { sleeps += 1 },
    maxAttempts: 5,
    intervalMs: 10
  })
  assert.deepEqual(ready, { active: true, attempts: 3, status: 'Active' })
  assert.equal(sleeps, 2)

  await assert.rejects(
    waitForCloudFunctionActive({
      name: 'dataOp',
      queryInfo: async () => ({ ok: true, output: table('Updating') }),
      sleep: async () => {},
      maxAttempts: 2,
      intervalMs: 10
    }),
    /did not reach Active.*Updating/
  )
})
