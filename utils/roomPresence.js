const ROOM_STATUS_SEEN_KEY = 'roomStatusSeen'
const PARTNER_WELCOME_KEY = 'partnerWelcome'
// 客户端认得的 Room 配对状态只有这两个：列表结果只带回它们（utils/cloud.js），记下的状态也只认它们
const PAIRING_STATUSES = ['waiting', 'paired']

// 认得的配对状态原样返回，其余（缺失、不认识的取值）一律是 ''
function acceptedPairingStatus(status) {
  return PAIRING_STATUSES.includes(status) ? status : ''
}

// 旧版只记了状态字符串。新标记限定在同一房间，不能把换房当成配对。
function rememberRoomStatus(status, storage = createWxStorage()) {
  const current = acceptedPairingStatus(status)
  if (!current) return false
  const roomCode = storage.get('roomCode')
  if (!roomCode) return false
  const previous = storage.get(ROOM_STATUS_SEEN_KEY)
  const changedRoom = previous && typeof previous === 'object' && previous.roomCode !== roomCode
  const last = typeof previous === 'string' ? previous : previous && previous.status
  if (!changedRoom && last === current && typeof previous === 'object') return false
  if (!changedRoom && last === 'waiting' && current === 'paired') {
    markPartnerWelcomePending(storage, roomCode)
    return true
  }
  if ((changedRoom || current === 'waiting') && storage.get(PARTNER_WELCOME_KEY) === 'pending') {
    storage.set(PARTNER_WELCOME_KEY, '')
  }
  storage.set(ROOM_STATUS_SEEN_KEY, { roomCode, status: current })
  return false
}

function markPartnerWelcomePending(storage = createWxStorage(), roomCode = storage.get('roomCode')) {
  storage.set(ROOM_STATUS_SEEN_KEY, { roomCode, status: 'paired' })
  storage.set(PARTNER_WELCOME_KEY, 'pending')
}

// 待显示的欢迎只在首页确认欢迎条已渲染后才记为看过（issue #149）
function isPartnerWelcomePending(storage = createWxStorage()) {
  if (storage.get(PARTNER_WELCOME_KEY) !== 'pending') return false
  const previous = storage.get(ROOM_STATUS_SEEN_KEY)
  return !previous || typeof previous === 'string' || previous.roomCode === storage.get('roomCode')
}

function markPartnerWelcomeSeen(storage = createWxStorage()) {
  storage.set(PARTNER_WELCOME_KEY, 'seen')
}

function createWxStorage() {
  return {
    get(key) {
      try {
        return wx.getStorageSync(key) || ''
      } catch (error) {
        return ''
      }
    },
    set(key, value) {
      try {
        wx.setStorageSync(key, value)
      } catch (error) {}
    }
  }
}

module.exports = {
  acceptedPairingStatus,
  rememberRoomStatus,
  markPartnerWelcomePending,
  isPartnerWelcomePending,
  markPartnerWelcomeSeen
}
