function random01(x, y, seed) {
  let value = Math.imul(x + seed, 0x1f123bb5) ^ Math.imul(y - seed, 0x5f356495)
  value = Math.imul(value ^ (value >>> 15), 0x2c1b3c6d)
  value = Math.imul(value ^ (value >>> 12), 0x297a2d39)
  return ((value ^ (value >>> 15)) >>> 0) / 0xffffffff
}

function highPass(x, y, seed) {
  return 1.6 * random01(x, y, seed) - 0.4 * (
    random01(x - 1, y, seed) + random01(x + 1, y, seed) +
    random01(x, y - 1, seed) + random01(x, y + 1, seed)
  )
}

module.exports = { highPass }
