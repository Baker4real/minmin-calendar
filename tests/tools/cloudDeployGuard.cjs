// Official WeChat DevTools CLI often exits 0 even when cloud deploy/download fails (e.g. Updating state).
// Keep devtoolsCli.mjs read-only; authorized deploy scripts import these pure validators and readiness helpers.

const ANSI_PATTERN = /\u001b\[[0-9;?]*[A-Za-z]/g
const BENIGN_IDE_HANDOFF_PATTERN = /^[×✖]\s+IDE may already started at port \d+, trying to connect$/
const IDE_SERVER_READY_PATTERN = /^[√✔]\s+IDE server started successfully\b/

function stripAnsi(text) {
  return String(text || '').replace(ANSI_PATTERN, '')
}

function errorCandidateLines(lines) {
  const hasIdeReady = lines.some(line => IDE_SERVER_READY_PATTERN.test(line.trim()))
  if (!hasIdeReady) return lines
  return lines.filter(line => !BENIGN_IDE_HANDOFF_PATTERN.test(line.trim()))
}

function parseTableRows(clean) {
  const rows = new Map()
  for (const rawLine of clean.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line.startsWith('│') && !line.startsWith('|')) continue
    const cells = line.split(/[│|]/).map(cell => cell.trim()).filter(Boolean)
    if (cells.length < 2 || cells[0] === '(index)') continue
    rows.set(cells[0], cells.slice(1).map(v => v.replace(/^['"]|['"]$/g, '')))
  }
  return rows
}

function parseCloudDeployOutput(output, expectedNames = []) {
  const clean = stripAnsi(output)
  const lines = clean.split(/\r?\n/)
  const hasSuccessBanner = lines.some(line => /^[√✔]\s+deploy cloudfunctions\b/.test(line.trim()))
  const scanLines = errorCandidateLines(lines)
  const hasErrorMarker = scanLines.some(line => /^(?:[×✖‼⚠]\s+|\[error\])/.test(line.trim()))
  const rows = parseTableRows(clean)
  const results = {}
  for (const [name, cols] of rows.entries()) {
    results[name] = { success: cols[0] === 'true', columns: cols }
  }
  const names = Array.isArray(expectedNames) ? expectedNames.filter(Boolean) : []
  const missing = names.filter(name => !Object.hasOwn(results, name))
  const failed = names.filter(name => Object.hasOwn(results, name) && !results[name].success)
  const anyTableFalse = Object.values(results).some(item => !item.success)
  const ok = Boolean(
    hasSuccessBanner &&
    !hasErrorMarker &&
    !anyTableFalse &&
    missing.length === 0 &&
    failed.length === 0 &&
    (names.length > 0 ? true : Object.keys(results).length > 0)
  )
  const errorLine = lines.find(line => /FailedOperation|\[error\]|fail to deploy/i.test(line)) || ''
  return { ok, results, missing, failed, errorSummary: errorLine.trim().slice(0, 300) }
}

function parseCloudDownloadOutput(output) {
  const clean = stripAnsi(output)
  const lines = clean.split(/\r?\n/)
  const hasSuccessBanner = lines.some(line => /^[√✔]\s+download cloudfunction\b/.test(line.trim()))
  const scanLines = errorCandidateLines(lines)
  const hasErrorMarker = scanLines.some(line => /^(?:[×✖‼⚠]\s+|\[error\])/.test(line.trim()))
  const ok = hasSuccessBanner && !hasErrorMarker
  const errorLine = scanLines.find(line => /FailedOperation|\[error\]/i.test(line))
    || scanLines.find(line => /^[×✖‼⚠]\s+/.test(line.trim()))
    || ''
  return { ok, errorSummary: errorLine.trim().slice(0, 300) }
}

function parseCloudInfoStatus(output, name) {
  const clean = stripAnsi(output)
  const rows = parseTableRows(clean)
  const cols = rows.get(name)
  return cols && cols[0] ? cols[0] : null
}

async function waitForCloudFunctionActive({
  name,
  queryInfo,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  maxAttempts = 15,
  intervalMs = 3000
}) {
  if (!name || typeof queryInfo !== 'function') throw new TypeError('name and queryInfo are required')
  let lastStatus = null
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const answer = await queryInfo(attempt)
    if (answer && answer.ok === false) {
      throw new Error(`cloud-info query failed for ${name}: ${answer.error || 'unknown error'}`)
    }
    const text = typeof answer === 'string' ? answer : (answer && answer.output) || ''
    lastStatus = parseCloudInfoStatus(text, name)
    if (lastStatus === 'Active') {
      return { active: true, attempts: attempt, status: lastStatus }
    }
    if (attempt < maxAttempts) await sleep(intervalMs)
  }
  throw new Error(`cloud function ${name} did not reach Active after ${maxAttempts} attempts (last status: ${lastStatus || 'unknown'})`)
}

module.exports = {
  parseCloudDeployOutput,
  parseCloudDownloadOutput,
  parseCloudInfoStatus,
  waitForCloudFunctionActive
}
