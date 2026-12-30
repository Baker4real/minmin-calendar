const STALE_ROOM_MESSAGES = [
  '无权访问该房间',
  '未加入任何房间',
  '未加入该房间',
  '房间不存在'
]

const STALE_ROOM_ERROR_CODES = [
  'ROOM_ACCESS_DENIED',
  'ROOM_NOT_FOUND',
  'NO_ACTIVE_ROOM'
]

const MISSING_RECORD_ERROR_CODES = [
  'RECORD_NOT_FOUND'
]

function isStaleRoomFailure(result) {
  const errorCode = getErrorCode(result)
  if (errorCode) return STALE_ROOM_ERROR_CODES.includes(errorCode)

  const message = String(result && result.msg ? result.msg : '')
  return STALE_ROOM_MESSAGES.some(text => message === text || message.startsWith(`${text}：`))
}

function isMissingRecordFailure(outcome) {
  if (!outcome || typeof outcome !== 'object') return false
  if (outcome.kind && outcome.kind !== 'business-failure') return false
  const errorCode = getErrorCode(outcome)
  if (errorCode) return MISSING_RECORD_ERROR_CODES.includes(errorCode)
  const raw = outcome.message != null ? outcome.message : outcome.msg
  const text = raw == null ? '' : String(raw).trim()
  if (!text) return false
  return text === USER_FAILURE_COPY.missing || classifyUserFailure(text) === 'missing'
}

function shouldClearCachedRoom(result, roomCode) {
  if (isStaleRoomFailure(result)) return true

  if (getErrorCode(result)) {
    return false
  }

  if (result && result.code === 1) {
    return true
  }

  return result && result.code === 0 && !roomCode
}

function getErrorCode(result) {
  return String(result && result.errorCode ? result.errorCode : '')
}

const USER_FAILURE_COPY = {
  network: '网络不太稳定，请重试',
  room: '当前设备已不在该同步空间中，记录没有删除。请重新连接或新建同步空间后再继续',
  missing: '这条记录已经不在了，请返回列表查看',
  unknown: '这次没有完成，请重试'
}

// 兼容已部署云函数返回的旧「房间 / 房间码」业务提示，在面向用户展示层统一收敛为中性多端同步用语。
const NEUTRAL_ROOM_COPY_MAP = {
  '请填写房间码': '请填写同步码',
  '房间不存在，请检查房间码': '同步空间不存在，请检查同步码',
  '这是你自己的房间': '不能重复加入当前设备所在的同步空间',
  '房间已满': '该同步空间已达到两台设备上限',
  '你已加入其他房间，请先解除绑定后再创建新房间': '当前设备已连接其他同步空间，请先解除绑定后再新建',
  '你已加入其他房间，请先解除绑定后再加入新房间': '当前设备已连接其他同步空间，请先解除绑定后再连接',
  '房间码生成失败，请重试': '同步码生成失败，请重试',
  '房间恢复失败，请重试': '同步空间恢复失败，请重试',
  '房间标识冲突，请重试': '同步空间状态冲突，请重试',
  '房间成员资格冲突，请重试': '同步空间连接状态冲突，请重试'
}

function presentUserFailure(raw, logger) {
  const text = raw == null ? '' : String(raw).trim()
  const sink = logger && typeof logger.error === 'function' ? logger : console
  if (!text) {
    sink.error(raw || 'room action failed')
    return USER_FAILURE_COPY.unknown
  }
  if (Object.prototype.hasOwnProperty.call(NEUTRAL_ROOM_COPY_MAP, text)) {
    return NEUTRAL_ROOM_COPY_MAP[text]
  }
  const category = classifyUserFailure(text)
  if (!category) return text
  sink.error(text)
  return USER_FAILURE_COPY[category]
}

function classifyUserFailure(text) {
  if (isSafeProductCopy(text)) return null
  const body = text.replace(/^(加入失败|创建失败|解除绑定失败|同步房间状态失败|同步状态获取失败)：/, '')
  const prefixed = body !== text
  if (isNetworkFailure(text) || isNetworkFailure(body)) return 'network'
  if (text.indexOf('记录不存在') !== -1 || body.indexOf('记录不存在') !== -1) return 'missing'
  if (isRoomChangeFailure(text) || isRoomChangeFailure(body)) return 'room'
  if (prefixed || hasTechnicalMarker(text)) return 'unknown'
  return null
}

function isSafeProductCopy(text) {
  if (Object.values(USER_FAILURE_COPY).indexOf(text) !== -1) return true
  if (hasTechnicalMarker(text)) return false
  return /请(重试|检查|重新绑定|先|返回|稍后|输入|选择|编辑|确认)/.test(text)
}

function isNetworkFailure(text) {
  return /超时|timeout|timed out|network|econn|enotfound|etimedout|eai_again|socket|fetch failed|request:fail/i.test(text)
}

function isRoomChangeFailure(text) {
  if (/ROOM_ACCESS_DENIED|ROOM_NOT_FOUND|NO_ACTIVE_ROOM/.test(text)) return true
  return STALE_ROOM_MESSAGES.some(item => text === item || text.startsWith(`${item}：`))
}

function hasTechnicalMarker(text) {
  return /\(\d+\s*ms\)|Error:|[A-Za-z]{3,}/.test(text)
}

function buildRoomRepairAction(outcome, options = {}) {
  const repair = outcome && outcome.repair ? outcome.repair : {}
  const roomCode = outcome && outcome.roomCode ? outcome.roomCode : (repair.roomCode || '')

  if (repair.kind === 'success' && repair.bound) {
    return {
      kind: 'room-repair',
      action: 'retry',
      message: options.retryMessage || '已重新连上同步空间，再试一次',
      roomCode
    }
  }

  if (repair.kind === 'success' && !repair.bound) {
    return {
      kind: 'room-repair',
      action: 'rebind',
      message: options.rebindMessage || USER_FAILURE_COPY.room,
      roomCode
    }
  }

  return {
    kind: 'room-repair',
    action: 'repair-retry',
    message: presentUserFailure(repair.message || '同步状态获取失败，请稍后重试'),
    roomCode
  }
}

const OPERATION_COPY = {
  list: { title: '加载失败', retry: '加载失败，请检查网络', repairedTitle: '已重新连上同步空间', repaired: '已重新连上同步空间，再试一次' },
  save: {
    title: '保存失败',
    check: '还不确定有没有存上。回到列表刷新看看，已经有了就不用再记',
    repairedTitle: '已重新连上同步空间'
  },
  delete: {
    title: '删除失败',
    check: '还不确定有没有删掉。回到列表刷新看看',
    repairedTitle: '已重新连上同步空间'
  },
  export: { title: '导出失败', retry: '导出失败，请检查网络', repairedTitle: '已重新连上同步空间', repaired: '同步状态已更新，请重试导出' },
  home: { title: '日历加载失败', repairedTitle: '已重新连上同步空间', repaired: '同步状态已更新，请重新加载日历' }
}

// The operation, not the caller, decides whether another attempt needs a record check.
function presentRoomAccessFailure(outcome, operation) {
  const copy = OPERATION_COPY[operation]
  const home = operation === 'home'
  const repair = outcome && outcome.kind === 'room-repair' ? buildRoomRepairAction(outcome) : null
  const result = repair ? { ...outcome, ...repair } : outcome

  if (outcome && outcome.kind === 'no-room') {
    return {
      mode: home ? 'inline' : 'navigate-to-bind',
      title: home ? '还没连接同步空间' : '请先连接同步空间',
      content: home ? '需要先新建同步空间或输入同步码\n即可开始记录与同步日历'
        : operation === 'export' ? '导出前需要先连接同步空间' : '当前操作需要先连接同步空间',
      action: 'bind',
      actionText: '去绑定',
      result: { kind: 'no-room', message: '请先连接同步空间' }
    }
  }

  if (repair && repair.action === 'rebind') {
    return {
      mode: home ? 'inline' : 'navigate-to-bind',
      title: '已不在该同步空间',
      content: home ? '当前设备已不在该同步空间中，记录没有删除。重新绑定后再看日历' : repair.message,
      action: 'bind',
      actionText: '去绑定',
      result
    }
  }

  if (outcome && outcome.kind === 'save-not-applied') {
    const message = '没有保存成功，请重试'
    return {
      mode: 'acknowledge', title: copy.title, content: message, action: 'refresh-check',
      result: { kind: 'retryable-failure', action: 'refresh-check', message }
    }
  }

  if (outcome && outcome.kind === 'delete-not-applied') {
    const message = '没有删除成功，请重试'
    return {
      mode: 'acknowledge', title: copy.title, content: message, action: 'refresh-check',
      result: { kind: 'retryable-failure', action: 'refresh-check', message }
    }
  }

  if (repair || (outcome && outcome.kind === 'retryable-failure')) {
    const repaired = repair && repair.action === 'retry'
    const title = repaired ? copy.repairedTitle
      : repair && (home || operation === 'export') ? '同步空间核对失败' : copy.title
    const message = repaired ? copy.repaired : repair ? repair.message
      : home ? presentUserFailure(outcome.message || '请检查网络后重试') : copy.retry
    if (copy.check) {
      // Remove a direct-retry suffix before asking the user to check a mutation.
      const explanation = repaired ? '已重新连上同步空间' : repair ? message.replace(/，请重试$/, '') : ''
      const content = explanation ? `${explanation}\n\n${copy.check}` : copy.check
      return {
        mode: 'acknowledge', title, content, action: 'refresh-check',
        result: { ...result, action: 'refresh-check', message: content }
      }
    }
    // Home and the record tab keep a recoverable read failure inside the page: Home's inline Room
    // status, the record tab's segment failure screen or inline retry (#194).
    return {
      mode: home || operation === 'list' ? 'inline' : 'retry', title, content: message,
      action: 'retry', actionText: home && repaired ? '重新加载' : '重试', result
    }
  }

  const content = isMissingRecordFailure(outcome)
    ? USER_FAILURE_COPY.missing
    : presentUserFailure(outcome && outcome.message ? outcome.message : copy.title)
  return {
    mode: home ? 'inline' : 'toast', title: copy.title, content,
    action: home ? 'retry' : 'none', actionText: home ? '重试' : '',
    result: { ...outcome, message: content }
  }
}

function buildRoomDisplayState(room) {
  if (room && room.bound && room.roomCode) {
    return { roomCode: room.roomCode, roomCodeDisplay: room.roomCode }
  }
  if (room && (room.kind === 'retryable-failure' || room.errorMsg)) {
    return { roomCode: '', roomCodeDisplay: '同步失败，请重试' }
  }
  return { roomCode: '', roomCodeDisplay: '未绑定' }
}

function buildRoomDisplayStateFromAccessOutcome(outcome) {
  if (outcome && outcome.kind === 'room-repair') {
    const repair = outcome.repair || {}
    if (repair.kind === 'success') {
      return buildRoomDisplayState(repair)
    }
    return null
  }

  if (outcome && outcome.kind === 'no-room') {
    return buildRoomDisplayState(null)
  }

  return null
}

module.exports = {
  presentRoomAccessFailure,
  buildRoomDisplayStateFromAccessOutcome,
  buildRoomDisplayState,
  buildRoomRepairAction,
  isMissingRecordFailure,
  isStaleRoomFailure,
  presentUserFailure,
  shouldClearCachedRoom
}
