const ROOM_CODE_KEY = 'roomCode'
const ROOM_CODE_PATTERN = /^[A-Z0-9]{6}$/

function normalizeRoomCode(value, { stripAllSpaces = false } = {}) {
  const text = String(value || '')
  return (stripAllSpaces ? text.replace(/\s/g, '') : text.trim()).toUpperCase()
}

function isValidRoomCode(value) {
  return typeof value === 'string' && ROOM_CODE_PATTERN.test(value)
}

module.exports = {
  ROOM_CODE_KEY,
  normalizeRoomCode,
  isValidRoomCode
}
