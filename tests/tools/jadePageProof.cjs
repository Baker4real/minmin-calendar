// Offline WXML replays use the packaged artwork from the same checkout as the page.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { readSource } = require('../sourceFiles')
const { contrastRatio } = require('../contrast')
const { workspaceRequire } = require('./playwrightBrowsers.cjs')
const root = path.resolve(__dirname, '../..')

function readBrandWxml(file) {
  const ribbon = fs.readFileSync(path.join(root, 'images/brand-ribbon.png')).toString('base64')
  return readSource(file).replaceAll('/images/brand-ribbon.png', 'data:image/png;base64,' + ribbon)
}

// Sample currentColor and the composited surface at the same point, including translucent tracks.
async function checkTextContrast(locator) {
  const { Jimp } = workspaceRequire(root)('jimp-modern')
  const original = await locator.evaluate(node => {
    const style = node.getAttribute('style')
    node.style.webkitTextFillColor = 'transparent'
    return style
  })
  const sample = async () => {
    const image = await Jimp.read(await locator.screenshot())
    const color = image.getPixelColor(Math.floor(image.width / 2), Math.floor(image.height / 2))
    return '#' + (color >>> 8).toString(16).padStart(6, '0')
  }
  const ground = await sample()
  await locator.evaluate(node => { node.style.boxShadow = 'inset 0 0 0 100vw currentColor' })
  const ink = await sample()
  await locator.evaluate((node, style) => style === null ? node.removeAttribute('style') : node.setAttribute('style', style), original)
  const ratio = contrastRatio(ink, ground)
  assert.ok(ratio >= 4.5, `${locator}: ${ink} on ${ground} gives ${ratio}:1`)
  return ratio
}

async function checkSegment(track, tone) {
  const choice = track.locator('[aria-checked=true]')
  const thumb = await track.locator('.segment-thumb').boundingBox()
  const box = await choice.boundingBox()
  for (const key of ['x', 'y', 'width', 'height']) {
    assert.ok(Math.abs(box[key] - thumb[key]) < 1, `${tone} thumb misses selected option: ${key}`)
  }
  await checkTextContrast(choice)
  const colors = await choice.evaluate(node => {
    const thumb = node.parentElement.querySelector('.segment-thumb')
    const idle = getComputedStyle(thumb)
    const result = [getComputedStyle(node).color, idle.backgroundColor, idle.borderColor]
    const hover = node.getAttribute('hover-class')
    node.classList.add(hover)
    const pressed = getComputedStyle(node)
    result.push(pressed.backgroundColor, pressed.borderColor)
    node.classList.remove(hover)
    return result
  })
  for (const color of colors) {
    const [red, green] = color.match(/\d+/g).map(Number)
    assert.ok(tone === 'mint' ? green > red : red > green, `${tone} selection changes tone when pressed: ${colors}`)
  }
}

module.exports = { readBrandWxml, checkSegment, checkTextContrast }
