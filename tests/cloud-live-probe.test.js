const assert = require('node:assert/strict')
const path = require('node:path')
const test = require('node:test')
const { pathToFileURL } = require('node:url')

const loadModule = rel => import(pathToFileURL(path.join(__dirname, '..', rel)).href)

function validReport() {
  return {
    getMyRoom: { ms: 420, code: 0, hasRoomCode: true, status: 'paired' },
    createRoom: { ms: 350, code: 0, sameActiveRoom: true, status: 'paired' },
    periodsList: {
      ms: 410,
      code: 0,
      roomStatus: 'paired',
      responseKeys: ['code', 'data', 'roomStatus'],
      hasArray: true,
      hasRecords: true,
      anyNoteKey: false,
      leakedKeys: [],
      sampleKeys: ['_id', 'createdByMe', 'duration', 'endDate', 'flow', 'startDate', 'status', 'symptoms']
    },
    memoriesList: {
      ms: 430,
      code: 0,
      roomStatus: 'paired',
      responseKeys: ['code', 'data', 'roomStatus'],
      hasArray: true,
      hasRecords: true,
      anyNoteKey: false,
      leakedKeys: [],
      sampleKeys: ['_id', 'createdByMe', 'date']
    },
    nonexistentUpdate: { ms: 500, code: -1, errorCode: 'RECORD_NOT_FOUND' },
    nonexistentRemove: { ms: 460, code: -1, errorCode: 'RECORD_NOT_FOUND' },
    futureAddRejected: { ms: 360, code: -1, rejected: true },
    joinEmptyRejected: { ms: 320, code: -1, rejected: true },
    login: { ms: 300, hasValidOpenid: true }
  }
}

test('parseCloudProbeArgs accepts --ws and --timeout and rejects malformed or unknown flags', async () => {
  const { parseCloudProbeArgs } = await loadModule('tests/tools/cloudLiveProbe.mjs')
  assert.deepEqual(parseCloudProbeArgs([]), { ws: 'ws://127.0.0.1:9420', timeoutMs: 15000 })
  assert.deepEqual(
    parseCloudProbeArgs(['--ws', 'ws://127.0.0.1:15080', '--timeout', '20000']),
    { ws: 'ws://127.0.0.1:15080', timeoutMs: 20000 }
  )
  assert.throws(() => parseCloudProbeArgs(['--ws', 'http://127.0.0.1:15080']), /ws:\/\//)
  assert.throws(() => parseCloudProbeArgs(['--timeout', '500']), /1000\.\.60000/)
  assert.throws(() => parseCloudProbeArgs(['--bogus']), /Unknown option/)
})

test('evaluateCloudProbeReport passes clean zero-note probe and fails on leaked note/internal keys or missing RECORD_NOT_FOUND', async () => {
  const { evaluateCloudProbeReport, FORBIDDEN_RECORD_KEYS } = await loadModule('tests/tools/cloudLiveProbe.mjs')
  assert.equal(FORBIDDEN_RECORD_KEYS.includes('note'), true)
  assert.equal(FORBIDDEN_RECORD_KEYS.includes('_openid'), true)

  assert.deepEqual(evaluateCloudProbeReport(validReport()), { ok: true, failures: [] })

  const leakedNote = validReport()
  leakedNote.memoriesList.anyNoteKey = true
  leakedNote.memoriesList.leakedKeys = ['note']
  const leakedVerdict = evaluateCloudProbeReport(leakedNote)
  assert.equal(leakedVerdict.ok, false)
  assert.ok(leakedVerdict.failures.some(line => line.includes('memoriesList') && line.includes('note')))

  const missingErrorCode = validReport()
  missingErrorCode.nonexistentUpdate = { ms: 400, code: -1, errorCode: 'ROOM_CODE_REQUIRED' }
  const codeVerdict = evaluateCloudProbeReport(missingErrorCode)
  assert.equal(codeVerdict.ok, false)
  assert.ok(codeVerdict.failures.some(line => line.includes('RECORD_NOT_FOUND')))

  const roomMismatch = validReport()
  roomMismatch.createRoom.sameActiveRoom = false
  const roomVerdict = evaluateCloudProbeReport(roomMismatch)
  assert.equal(roomVerdict.ok, false)
  assert.ok(roomVerdict.failures.some(line => line.includes('createRoom')))
})
