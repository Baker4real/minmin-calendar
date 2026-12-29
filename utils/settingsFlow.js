const cloudApi = require('./cloud')
const roomSessionApi = require('./room')
const roomAccessOutcome = require('./roomAccessOutcome')
const roomRecordsSnapshot = require('./roomRecordsSnapshot')
const wxPrompts = require('./wxPrompts')
const { isValidRoomCode, normalizeRoomCode: canonicalizeRoomCode } = require('./roomCode')
const { copyTextToClipboard } = require('./wxPlatform')

const PERIOD_EXPORT_FIELDS = ['_id', 'startDate', 'endDate', 'status', 'duration', 'flow', 'symptoms']
const MEMORY_EXPORT_FIELDS = ['_id', 'date']

let pendingRoomLeave = null

// Pages render the outcome; confirmation, server leave and the pending notice belong here.
async function leaveRoom(options = {}) {
  const onResult = options.onResult || (() => {})
  const finish = result => {
    onResult(result)
    return result
  }
  if (typeof options.confirm !== 'function') return finish({ kind: 'cancelled' })
  const action = await options.confirm({
    name: '解除绑定',
    title: '解除绑定？',
    content: roomLeaveContent(options.roomStatus, options.roomCode),
    actions: [
      { id: 'confirm', text: '解除绑定', kind: 'danger' },
      { id: 'cancel', text: '取消', kind: 'secondary' }
    ]
  })
  if (action !== 'confirm') return finish({ kind: 'cancelled' })

  const roomSession = options.roomSession || roomSessionApi
  const result = await roomSession.leaveRoom()
  if (result.kind === 'superseded') return finish(result)
  if (result.code !== 0) {
    return finish({ kind: 'failure', message: result.msg || '解除绑定失败，请稍后重试' })
  }
  const outcome = {
    kind: 'success',
    archived: result.archivedCount > 0,
    roomCode: normalizeDisplayRoomCode(options.roomCode)
  }
  pendingRoomLeave = { ...outcome, notifyOnBind: options.notifyOnBind === true }
  return finish(outcome)
}

function roomLeaveContent(roomStatus, roomCode) {
  const code = normalizeDisplayRoomCode(roomCode)
  const rejoin = code ? `同步码 ${code} ` : '原来的同步码'
  if (roomStatus === 'paired') {
    return `解除后本设备将不再显示这本日历；记录仍保留在云端，另一端照常同步。如需重新连接，输入${rejoin}即可`
  }
  if (roomStatus === 'waiting') {
    return '当前仅本设备使用。解除后云端同步空间会归档保存，记录不会删除；之后点「新建同步空间」即可恢复原来的同步空间和记录'
  }
  return `解除后本设备将不再显示这本日历，记录不会删除。另一端仍保持连接时，可用${rejoin}重新连接；仅剩本设备时，点「新建同步空间」恢复`
}

function consumeRoomLeaveOutcome(options = {}) {
  const outcome = pendingRoomLeave
  pendingRoomLeave = null
  if (!outcome) return null
  if (outcome.notifyOnBind) {
    showToast(resolveWxApi(options), { title: '已解除绑定', icon: 'none' })
  }
  return {
    kind: outcome.kind,
    archived: outcome.archived,
    roomCode: outcome.roomCode,
    recoveryText: roomLeaveRecoveryText(outcome)
  }
}

function roomLeaveRecoveryText(outcome) {
  if (outcome.archived) return '原来的同步空间已归档保存，点「新建同步空间」即可恢复'
  const code = normalizeDisplayRoomCode(outcome.roomCode)
  const rejoin = code ? `同步码 ${code}` : '原来的同步码'
  return `如需重新连接，请输入${rejoin}`
}

async function copyRoomCode(options = {}) {
  const wxApi = resolveWxApi(options)
  const roomCode = normalizeDisplayRoomCode(options.roomCode)
  if (!roomCode) {
    showToast(wxApi, { title: '请先连接同步空间', icon: 'none' })
    return { kind: 'unbound' }
  }

  const copied = await copyTextToClipboard({
    text: roomCode,
    wx: wxApi,
    successToast: { title: '同步码已复制' },
    failToast: { title: '复制失败', icon: 'error' }
  })
  if (!copied.ok) {
    return {
      kind: 'copy-failed',
      message: copied.unavailable
        ? '剪贴板不可用'
        : roomAccessOutcome.presentUserFailure(getErrorMessage(copied.error))
    }
  }
  return { kind: 'success', roomCode }
}

async function exportRecordsAsJson(options = {}) {
  const wxApi = resolveWxApi(options)
  const cloud = options.cloud || cloudApi
  const roomSession = options.roomSession || roomSessionApi
  const now = options.now || (() => new Date().toISOString())
  const navigateToBind = options.navigateToBind || createNavigateToBind(wxApi)
  const hideLoading = createLoadingGuard(wxApi)
  const roomCode = options.roomSession?.getRoomCode()
  const isCurrent = repair => (!options.isCurrent || options.isCurrent()) &&
    (!options.roomSession || (repair?.roomCode ?? roomCode) === roomSession.getRoomCode())

  if (options.confirmBeforeExport) {
    const confirmation = await confirmExport({ confirm: options.confirm })
    if (confirmation.kind !== 'confirmed') {
      return confirmation
    }
  }

  showLoading(wxApi, { title: '导出中...' })
  try {
    const client = createRoomDataClient(cloud, roomSession)
    const snapshot = await roomRecordsSnapshot.loadExportRecordsSnapshot({
      client: { list: collection => isCurrent() ? client.list(collection) : { kind: 'superseded' } }
    })
    if (!isCurrent(snapshot.outcome?.repair)) {
      hideLoading()
      return { kind: 'superseded' }
    }
    if (snapshot.kind !== 'success') {
      hideLoading()
      const current = () => isCurrent(snapshot.outcome.repair)
      return handleExportLoadFailure(wxApi, snapshot.outcome,
        () => current() ? exportRecordsAsJson(options) : { kind: 'superseded' },
        () => { if (current()) navigateToBind() })
    }

    const payload = {
      exportTime: normalizeExportTime(now()),
      periods: projectExportRecords(snapshot.collections.periods.data, PERIOD_EXPORT_FIELDS),
      memories: projectExportRecords(snapshot.collections.memories.data, MEMORY_EXPORT_FIELDS)
    }
    const json = JSON.stringify(payload, null, 2)
    hideLoading()

    const copied = await copyTextToClipboard({
      text: json,
      wx: wxApi,
      isActive: () => isCurrent(),
      successToast: { title: '已复制到剪贴板' },
      failToast: { title: '复制失败', icon: 'error' }
    })
    if (!isCurrent()) return { kind: 'superseded' }
    if (!copied.ok) {
      return {
        kind: 'copy-failed',
        message: copied.unavailable
          ? '剪贴板不可用'
          : roomAccessOutcome.presentUserFailure(getErrorMessage(copied.error))
      }
    }
    return { kind: 'copied' }
  } catch (error) {
    hideLoading()
    showToast(wxApi, { title: '导出失败', icon: 'error' })
    return {
      kind: 'export-failed',
      message: roomAccessOutcome.presentUserFailure(getErrorMessage(error))
    }
  }
}

async function confirmResync(options = {}) {
  if (typeof options.confirm !== 'function') return { kind: 'cancelled' }
  const action = await options.confirm({
    name: '重新同步数据',
    title: '重新同步数据？',
    content: '重新从云端核对当前同步空间状态，不会删除任何记录',
    actions: [
      { id: 'confirm', text: '重新同步', kind: 'primary' },
      { id: 'cancel', text: '取消', kind: 'secondary' }
    ]
  })
  return { kind: action === 'confirm' ? 'confirmed' : 'cancelled' }
}

// 不论本机是否有码都请求云端。无缓存时 getActiveRoom 会把业务错误也归入未绑定。
async function readSettingsRoom(roomSession = roomSessionApi) {
  const room = await roomSession.repairCachedRoom(roomSession.getRoomCode())
  if (room.kind === 'success' && !room.bound) return { kind: 'no-room', bound: false, roomCode: '' }
  if (room.bound && !isValidRoomCode(room.roomCode)) return { kind: 'retryable-failure' }
  return room
}

async function clearLocalCache(options = {}) {
  const wxApi = resolveWxApi(options)
  const roomSession = options.roomSession || roomSessionApi

  try {
    roomSession.clearLocalRoom()
  } catch {
    return { kind: 'failure', room: { kind: 'retryable-failure' } }
  }
  const room = await readSettingsRoom(roomSession)
  if (room.kind === 'retryable-failure') return { kind: 'failure', room }
  showToast(wxApi, { title: '已重新同步' })
  return { kind: 'success', room }
}

async function confirmExport(options = {}) {
  if (typeof options.confirm !== 'function') return { kind: 'cancelled' }
  const action = await options.confirm({
    name: '导出数据',
    title: '导出数据',
    content: '会将全部结构化经期和欢乐时光打点记录复制到剪贴板，便于自行备份保存。目前还不能导入恢复。',
    actions: [
      { id: 'confirm', text: '开始导出', kind: 'primary' },
      { id: 'cancel', text: '取消', kind: 'secondary' }
    ]
  })
  return { kind: action === 'confirm' ? 'confirmed' : 'cancelled' }
}

function projectExportRecords(records, allowedFields) {
  return (Array.isArray(records) ? records : []).map(record => pickExportFields(record, allowedFields))
}

function pickExportFields(record, allowedFields) {
  if (!record || typeof record !== 'object') return {}
  const projected = {}
  for (const key of allowedFields) {
    if (Object.prototype.hasOwnProperty.call(record, key) && record[key] !== undefined) {
      projected[key] = key === 'symptoms' && Array.isArray(record[key]) ? [...record[key]] : record[key]
    }
  }
  return projected
}

function createRoomDataClient(cloud, roomSession) {
  if (!cloud || typeof cloud.createRoomDataClient !== 'function') {
    return null
  }
  return cloud.createRoomDataClient({ roomSession, requireListData: true })
}

function handleExportLoadFailure(wxApi, outcome, retryExport, navigateToBind) {
  const presentation = roomAccessOutcome.presentRoomAccessFailure(outcome, 'export')
  return wxPrompts.present(presentation, {
    wx: wxApi,
    retry: retryExport,
    navigateToBind,
    fallback: presentation.mode === 'toast' ? { kind: 'export-failed', message: presentation.content } : outcome
  })
}

function createLoadingGuard(wxApi) {
  let hidden = false
  return function hideLoading() {
    if (hidden) return
    hidden = true
    if (wxApi && typeof wxApi.hideLoading === 'function') {
      wxApi.hideLoading()
    }
  }
}

function normalizeDisplayRoomCode(value) {
  const roomCode = canonicalizeRoomCode(value)
  if (!roomCode || roomCode === '未绑定') {
    return ''
  }
  return roomCode
}

function normalizeExportTime(value) {
  if (typeof value === 'string') return value
  if (value instanceof Date) return value.toISOString()
  return new Date(value || Date.now()).toISOString()
}

function showToast(wxApi, options) {
  if (wxApi && typeof wxApi.showToast === 'function') {
    wxApi.showToast(options)
  }
}

function showLoading(wxApi, options) {
  if (wxApi && typeof wxApi.showLoading === 'function') {
    wxApi.showLoading(options)
  }
}

function createNavigateToBind(wxApi) {
  if (wxApi && typeof wxApi.navigateTo === 'function') {
    return () => wxApi.navigateTo({ url: '/pages/bind/bind' })
  }
  return () => {}
}

function getWx() {
  if (typeof wx === 'undefined') {
    throw new Error('wx is unavailable outside the WeChat runtime')
  }
  return wx
}

function resolveWxApi(options) {
  if (options && Object.prototype.hasOwnProperty.call(options, 'wx')) {
    return options.wx
  }
  return getWx()
}

function getErrorMessage(error) {
  return error && error.message ? error.message : String(error || '未知错误')
}

module.exports = {
  leaveRoom,
  consumeRoomLeaveOutcome,
  copyRoomCode,
  exportRecordsAsJson,
  readSettingsRoom,
  clearLocalCache,
  confirmResync,
  confirmExport
}
