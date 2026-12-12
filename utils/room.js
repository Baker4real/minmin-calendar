const ROOM_CODE_KEY = 'roomCode'
const roomAccessOutcome = require('./roomAccessOutcome')
const roomPresence = require('./roomPresence')
const { clearDepartedDrafts } = require('./recordDraft')

// An uncached lookup can span a binding and leave, with an empty cache at both ends.
let leaveGeneration = 0

// Only create/join code -5 means membership in another Room; copy is independently filtered.
function roomEntryFailure(result, logger) {
  return {
    code: -1,
    reason: result?.code === -5 ? 'already-in-other-room' : 'other-failure',
    msg: roomAccessOutcome.presentUserFailure(result?.msg, logger)
  }
}

function createRoomSession(options = {}) {
  const storage = options.storage || createWxStorage()
  const cloud = options.cloud || createWxCloud()
  const logger = options.logger || console

  function cacheBinding(code) {
    storage.set(ROOM_CODE_KEY, code)
    clearDepartedDrafts(storage, { current: code })
  }

  return {
    getRoomCode() {
      return normalizeRoomCode(storage.get(ROOM_CODE_KEY))
    },

    async getActiveRoom() {
      const cachedRoomCode = normalizeRoomCode(storage.get(ROOM_CODE_KEY))
      if (cachedRoomCode) {
        return { kind: 'success', bound: true, roomCode: cachedRoomCode }
      }

      try {
        const generation = leaveGeneration
        const res = await cloud.callFunction({ name: 'getMyRoom' })
        const currentRoomCode = normalizeRoomCode(storage.get(ROOM_CODE_KEY))
        const roomCode = normalizeRoomCode(res.result?.room?.roomCode)
        if (generation !== leaveGeneration || (currentRoomCode && currentRoomCode !== roomCode)) {
          return { kind: 'no-room', bound: false, roomCode: '' }
        }
        if (res.result?.code === 0 && roomCode) {
          cacheBinding(roomCode)
          return withMembershipStatus({ kind: 'success', bound: true, roomCode }, res.result.room)
        }
      } catch (error) {
        return {
          kind: 'retryable-failure',
          bound: false,
          roomCode: '',
          errorMsg: roomAccessOutcome.presentUserFailure(getErrorMessage(error), logger)
        }
      }

      return { kind: 'no-room', bound: false, roomCode: '' }
    },

    async getVerifiedActiveRoom() {
      const cachedRoomCode = normalizeRoomCode(storage.get(ROOM_CODE_KEY))
      if (!cachedRoomCode) {
        return this.getActiveRoom()
      }

      const repair = await this.repairCachedRoom(cachedRoomCode)
      if (repair && repair.kind === 'success' && repair.bound && repair.roomCode) {
        return repair
      }
      if (repair && repair.kind === 'success' && !repair.bound) {
        return { kind: 'no-room', bound: false, roomCode: '' }
      }

      return {
        kind: 'retryable-failure',
        bound: false,
        roomCode: '',
        errorMsg: repair && repair.message
          ? roomAccessOutcome.presentUserFailure(repair.message, logger)
          : '同步房间状态失败，请稍后重试'
      }
    },

    async repairCachedRoom(expectedRoomCode) {
      const expectedRoom = normalizeRoomCode(expectedRoomCode)
      const generation = leaveGeneration

      try {
        const res = await cloud.callFunction({ name: 'getMyRoom' })
        const currentRoomCode = normalizeRoomCode(storage.get(ROOM_CODE_KEY))
        // An earlier lookup must neither replace a newer binding nor undo a leave.
        if (generation !== leaveGeneration || currentRoomCode !== expectedRoom) {
          return { kind: 'success', bound: !!currentRoomCode, roomCode: currentRoomCode }
        }
        const roomCode = normalizeRoomCode(res.result?.room?.roomCode)
        if (res.result?.code === 0 && roomCode) {
          cacheBinding(roomCode)
          return withMembershipStatus({ kind: 'success', bound: true, roomCode }, res.result.room)
        }

        if (roomAccessOutcome.shouldClearCachedRoom(res.result, roomCode)) {
          storage.remove(ROOM_CODE_KEY)
          clearDepartedDrafts(storage, { left: expectedRoom })
          return { kind: 'success', bound: false, roomCode: '' }
        }

        return {
          kind: 'retryable-failure',
          message: roomAccessOutcome.presentUserFailure(
            '同步房间状态失败：' + getFailureMessage(res.result),
            logger
          )
        }
      } catch (error) {
        return {
          kind: 'retryable-failure',
          message: roomAccessOutcome.presentUserFailure(getErrorMessage(error), logger)
        }
      }
    },

    async createRoom() {
      try {
        const res = await cloud.callFunction({ name: 'createRoom' })
        if (res.result?.code !== 0) {
          return roomEntryFailure(res.result, logger)
        }

        const room = res.result.room || {}
        const roomCode = normalizeRoomCode(room.roomCode)
        if (!roomCode) {
          return roomEntryFailure({ msg: '创建失败：房间码为空' }, logger)
        }

        cacheBinding(roomCode)
        return { code: 0, roomCode, room: { ...room, roomCode } }
      } catch (error) {
        return roomEntryFailure({ msg: getErrorMessage(error) }, logger)
      }
    },

    async joinRoom(rawRoomCode) {
      const roomCode = normalizeRoomCode(rawRoomCode)
      if (roomCode.length !== 6) {
        return roomEntryFailure({ msg: '请输入\xA06\xA0位房间码' }, logger)
      }

      try {
        const res = await cloud.callFunction({
          name: 'joinRoom',
          data: { roomCode }
        })
        if (res.result?.code !== 0) {
          return roomEntryFailure(res.result, logger)
        }

        const joinedRoomCode = normalizeRoomCode(res.result.roomCode) || roomCode
        cacheBinding(joinedRoomCode)
        roomPresence.markPartnerWelcomePending(storage)
        return { code: 0, roomCode: joinedRoomCode }
      } catch (error) {
        return roomEntryFailure({ msg: getErrorMessage(error) }, logger)
      }
    },

    clearLocalRoom() {
      storage.remove(ROOM_CODE_KEY)
    },

    async leaveRoom() {
      try {
        const leavingRoom = normalizeRoomCode(storage.get(ROOM_CODE_KEY))
        const res = await cloud.callFunction({ name: 'leaveRoom' })
        if (normalizeRoomCode(storage.get(ROOM_CODE_KEY)) !== leavingRoom) return { kind: 'superseded' }
        if (res.result?.code !== 0) {
          return { code: -1, msg: roomAccessOutcome.presentUserFailure(res.result?.msg, logger) }
        }

        leaveGeneration += 1
        storage.remove(ROOM_CODE_KEY)
        clearDepartedDrafts(storage, { left: leavingRoom })
        return { code: 0, archivedCount: res.result.archivedCount }
      } catch (error) {
        return { code: -1, msg: roomAccessOutcome.presentUserFailure(getErrorMessage(error), logger) }
      }
    }
  }
}

function getRoomCode() {
  return createRoomSession().getRoomCode()
}

async function getActiveRoom() {
  return createRoomSession().getActiveRoom()
}

async function getVerifiedActiveRoom() {
  return createRoomSession().getVerifiedActiveRoom()
}

async function repairCachedRoom(roomCode) {
  return createRoomSession().repairCachedRoom(roomCode)
}

async function createRoom() {
  return createRoomSession().createRoom()
}

async function joinRoom(roomCode) {
  return createRoomSession().joinRoom(roomCode)
}

function clearLocalRoom() {
  createRoomSession().clearLocalRoom()
}

async function leaveRoom() {
  return createRoomSession().leaveRoom()
}

function createWxStorage() {
  const wxApi = getWx()
  return {
    get(key) {
      return wxApi.getStorageSync(key) || ''
    },
    set(key, value) {
      wxApi.setStorageSync(key, value)
    },
    remove(key) {
      wxApi.removeStorageSync(key)
    }
  }
}

function createWxCloud() {
  return getWx().cloud
}

function getWx() {
  if (typeof wx === 'undefined') {
    throw new Error('wx is unavailable outside the WeChat runtime')
  }
  return wx
}

function normalizeRoomCode(value) {
  return String(value || '').trim().toUpperCase()
}

function withMembershipStatus(outcome, room) {
  const status = room && room.status
  if (status !== 'waiting' && status !== 'paired') return outcome
  return { ...outcome, status }
}

function getErrorMessage(error) {
  return error && error.message ? error.message : String(error || '未知错误')
}

function getFailureMessage(result) {
  return result && result.msg ? result.msg : '未知错误'
}

module.exports = {
  createRoomSession,
  getRoomCode,
  getActiveRoom,
  getVerifiedActiveRoom,
  repairCachedRoom,
  createRoom,
  joinRoom,
  clearLocalRoom,
  leaveRoom
}
