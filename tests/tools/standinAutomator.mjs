// Automator connection, bounded timeouts, compiled runtime probe verification,
// page/DOM/scroll primitives, screenshot capture/cropping and captures.jsonl evidence.

import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { probeEndpoint } from './devtoolsPreflight.mjs'
import { buildCaptureEvidence, confirmRuntimeProbe } from './captureEvidence.mjs'

const localRequire = createRequire(import.meta.url)
export const DEFAULT_WS = 'ws://127.0.0.1:9420'
const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url))
export const PROJECT_ROOT = path.resolve(MODULE_DIR, '..', '..')
export const HOME = 'pages/index/index'

const { workspaceRequire } = localRequire('./playwrightBrowsers.cjs')
const require = workspaceRequire(PROJECT_ROOT)
const MiniProgram = require('miniprogram-automator/out/MiniProgram').default
const Connection = require('miniprogram-automator/out/Connection').default
const Transport = require('miniprogram-automator/out/Transport').default
const WebSocket = require('ws')

export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
export const log = message => console.log(`[standin] ${message}`)
export const warn = message => console.warn(`[standin] ${message}`)

export class StandinTimeout extends Error {}
export class StandinReset extends Error {}
// Safety stop: never retried, never followed by a capture.
export class StandinAbort extends Error {}

export function bounded(promise, ms, label) {
  let timer
  Promise.resolve(promise).catch(() => {}) // a late rejection after the timeout must not crash the process
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new StandinTimeout(`${label} timed out after ${ms}ms`)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

export async function until(predicate, ms, label) {
  const deadline = Date.now() + ms
  let lastError = null
  while (Date.now() < deadline) {
    try { if (await predicate()) return } catch (error) { lastError = error }
    await sleep(200)
  }
  throw new StandinTimeout(`waiting for ${label} timed out after ${ms}ms${lastError ? ` (${lastError.message})` : ''}`)
}

export function isSocketOpen(socket) {
  return !!socket && socket.readyState === WebSocket.OPEN
}

// automator.connect() cannot be cancelled; build the same MiniProgram on a socket we can terminate.
export async function connectBounded(wsEndpoint, ms = 15000) {
  await probeEndpoint(wsEndpoint)
  const socket = new WebSocket(wsEndpoint)
  socket.on('error', () => {}) // surfaced through 'close' / rejected calls instead of an uncaught 'error'
  const attempt = (async () => {
    await new Promise((resolve, reject) => {
      socket.once('open', resolve)
      socket.once('close', () => reject(new Error('automator socket closed during handshake')))
    })
    const mp = new MiniProgram(new Connection(new Transport(socket)))
    await mp.checkVersion()
    return mp
  })()
  try {
    return { mp: await bounded(attempt, ms, 'automator handshake'), socket }
  } catch (error) {
    socket.terminate()
    throw new Error(`${error.message}; check npm run devtools:preflight, MCP fallback in docs/devtools-verification.md`)
  }
}

// ---------------------------------------------------------------------------------------------
// App-service functions. Each is stringified and sent through automator evaluate: no closures
// over this module, ES2017 syntax, JSON-serializable arguments and results.

export function appReady() {
  return typeof wx !== 'undefined' && typeof getCurrentPages === 'function' && getCurrentPages().length > 0
}

export function readCompiledRuntimeProbe() {
  // Read the compile product; never manufacture or assign the runtime challenge here.
  return require('utils/__captureProbe.js')
}

export function appToday() {
  var d = new Date()
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
}

// openFrom: the navigateTo mock leaves the URL an entry built here instead of navigating.
export function clearEntryUrl() {
  delete getApp().__standinEntryUrl
  return true
}

export function takeEntryUrl() {
  var app = getApp()
  var url = app.__standinEntryUrl || null
  if (url) delete app.__standinEntryUrl
  return url
}

export function missingWxMethods(names) {
  return names.filter(function (name) { return typeof wx[name] !== 'function' })
}

// Calls a method of the top page from inside the app service and waits for its promise, at most 10 s.
// automator's Page.callMethod answers "this.<name> is not a function" for this app's pages although the
// method is on the instance (2026-11-15, base library 3.18.0).
export function callTopPage(name, args) {
  var pages = getCurrentPages()
  var page = pages[pages.length - 1]
  if (!page || typeof page[name] !== 'function') return { called: false, route: page ? page.route : '' }
  var settled = Promise.resolve(page[name].apply(page, args)).then(function (value) {
    try { return { called: true, value: value === undefined ? null : JSON.parse(JSON.stringify(value)) } } catch (e) { return { called: true, value: null } }
  }, function (error) {
    return { called: true, error: String((error && error.message) || error) }
  })
  var pending = new Promise(function (resolve) { setTimeout(function () { resolve({ called: true, pending: true }) }, 10000) })
  return Promise.race([settled, pending])
}

// Viewport-relative rect of the first match (SelectorQuery boundingClientRect: right for fixed sheets and
// transformed panels, unlike the automator's document offset), plus the page scroll offset.
// Avoid selectViewport().fields(...) which throws "An object could not be cloned." across DevTools 2.02's bridge.
export function selectorRect(selector) {
  var pages = getCurrentPages()
  var page = pages[pages.length - 1]
  var q = page && typeof page.createSelectorQuery === 'function' ? page.createSelectorQuery() : wx.createSelectorQuery()
  q.select(selector).boundingClientRect()
  q.selectViewport().boundingClientRect()
  q.selectViewport().scrollOffset()
  return new Promise(function (resolve) {
    q.exec(function (res) {
      var r = res && res[0]
      var v = (res && res[1]) || {}
      var s = (res && res[2]) || {}
      resolve(r ? { left: r.left, top: r.top, width: r.width, height: r.height, scrollTop: s.scrollTop || 0, viewportHeight: v.height || 0 } : null)
    })
  })
}

export function viewportOffset() {
  return new Promise(function (resolve) {
    wx.createSelectorQuery().selectViewport().scrollOffset(function (rect) { resolve(rect.scrollTop) }).exec()
  })
}

// ---------------------------------------------------------------------------------------------
// Runtime probe, screenshot capture, PNG cropping and evidence persistence

export async function confirmCompiledBuild({ evaluate, projectRoot, runtimeProof }) {
  if (!runtimeProof) return null
  try {
    const loaded = await evaluate(readCompiledRuntimeProbe)
    return confirmRuntimeProbe(projectRoot, runtimeProof, loaded)
  } catch (error) {
    throw new StandinAbort(`runtime proof failed: ${error.message}`)
  }
}

export function pngSize(buffer) {
  if (buffer.toString('ascii', 1, 4) !== 'PNG') throw new Error('screenshot is not a PNG')
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) }
}

export function cropPng(buffer, rect) {
  const { PNG } = require('pngjs')
  const src = PNG.sync.read(buffer)
  const x = Math.max(0, Math.min(src.width - 1, Math.floor(rect.x)))
  const y = Math.max(0, Math.min(src.height - 1, Math.floor(rect.y)))
  const width = Math.max(1, Math.min(src.width - x, Math.ceil(rect.x + rect.width) - x))
  const height = Math.max(1, Math.min(src.height - y, Math.ceil(rect.y + rect.height) - y))
  const dst = new PNG({ width, height })
  PNG.bitblt(src, dst, x, y, width, height, 0, 0)
  return { buffer: PNG.sync.write(dst), rect: { x, y, width, height } }
}

export function sanitizeName(name) {
  const safe = String(name || '').replace(/\.png$/i, '').replace(/[^A-Za-z0-9._-]/g, '_')
  if (!safe) throw new Error('screenshot name is required')
  return safe
}

export async function captureWithRetry(call, { attempts = 2 } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await call('captureScreenshot', mp => mp.screenshot(), 30000)
    } catch (error) {
      if (attempt >= attempts) throw error
      warn(`screenshot attempt ${attempt} failed (${error.message}); retrying`)
      await sleep(500)
    }
  }
}

export async function resolveCropRect({ crop, padding, evaluate, page, call }) {
  if (typeof crop === 'object') {
    return {
      selector: null,
      x: crop.x - padding,
      y: crop.y - padding,
      width: crop.width + 2 * padding,
      height: crop.height + 2 * padding,
      scrollTop: null
    }
  }
  // SelectorQuery rect, read until two reads 150 ms apart agree (a sheet still sliding in moves between reads)
  // and the element is inside the viewport: a sheet whose slide-in has not started yet sits still below the
  // bottom edge, so agreement alone would crop a 2px sliver (seen on the 151 recap sheet).
  let last = null
  const visible = r => r.top < (r.viewportHeight || Infinity) - 1 && r.top + r.height > 1 && r.height > 0
  for (let i = 0; i < 20; i++) {
    const r = await evaluate(selectorRect, crop)
    if (!r) break
    if (last && visible(r) && Math.abs(r.top - last.top) < 0.5 && Math.abs(r.left - last.left) < 0.5 && Math.abs(r.height - last.height) < 0.5) {
      return {
        selector: crop,
        x: r.left - padding,
        y: r.top - padding,
        width: r.width + 2 * padding,
        height: r.height + 2 * padding,
        scrollTop: r.scrollTop,
        source: 'selectorQuery'
      }
    }
    last = r
    await sleep(150)
  }
  if (last) warn(`crop rect for ${crop} did not settle inside the viewport in 20 reads; using the last one`)
  if (last) {
    return {
      selector: crop,
      x: last.left - padding,
      y: last.top - padding,
      width: last.width + 2 * padding,
      height: last.height + 2 * padding,
      scrollTop: last.scrollTop,
      source: 'selectorQuery-unsettled'
    }
  }
  const activePage = await page()
  const element = await call(`find ${crop}`, () => activePage.$(crop), 10000)
  if (!element) throw new Error(`crop element not found: ${crop}`)
  const offset = await call('element offset', () => element.offset(), 10000)
  const size = await call('element size', () => element.size(), 10000)
  const scrollTop = Number(await call('scrollTop', () => activePage.scrollTop(), 10000)) || 0
  // Element.getOffset is document-relative; the screenshot is the viewport.
  return {
    selector: crop,
    x: offset.left - padding,
    y: offset.top - scrollTop - padding,
    width: Number(size.width) + 2 * padding,
    height: Number(size.height) + 2 * padding,
    scrollTop
  }
}

export function persistCaptureEvidence({
  outDir,
  name,
  base64,
  info,
  rect,
  projectRoot,
  route,
  state,
  density,
  runtime,
  wsEndpoint,
  captureMeta,
  scenarioSummary,
  standinMeta
}) {
  let png = Buffer.from(base64, 'base64')
  const full = pngSize(png)
  const scale = full.width / info.windowWidth
  // The simulator is zoomed uniformly and the frame can be taller than windowHeight (native tab bar), so one
  // scale serves both axes.
  const scaleY = scale
  let cropInfo = null
  if (rect) {
    const px = { x: rect.x * scale, y: rect.y * scaleY, width: rect.width * scale, height: rect.height * scaleY }
    const cropped = cropPng(png, px)
    png = cropped.buffer
    cropInfo = {
      selector: rect.selector,
      cssRect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      scrollTop: rect.scrollTop,
      pxRect: cropped.rect
    }
  }
  mkdirSync(outDir, { recursive: true })
  const file = path.join(outDir, `${name}.png`)
  const size = pngSize(png)
  const evidence = {
    ...buildCaptureEvidence({
      projectPath: projectRoot,
      file,
      route,
      viewport: { width: info.windowWidth, height: info.windowHeight },
      state,
      density,
      runtime,
      wsEndpoint
    }),
    image: {
      width: size.width,
      height: size.height,
      sha256: createHash('sha256').update(png).digest('hex'),
      pxPerCssPx: Number(scale.toFixed(4)),
      fullFrame: full,
      frameCss: { width: Math.round(full.width / scale), height: Math.round(full.height / scale) }
    },
    crop: cropInfo,
    ...(captureMeta ? { run: captureMeta } : {}),
    scenario: scenarioSummary,
    standin: standinMeta
  }
  writeFileSync(file, png)
  appendFileSync(path.join(outDir, 'captures.jsonl'), JSON.stringify(evidence) + '\n')
  log(`captured ${info.windowWidth}x${info.windowHeight} ${route}${cropInfo ? ` crop ${cropInfo.selector || 'rect'}` : ''}: ${file}`)
  return evidence
}

// Fresh homepage instance on the real cloud (detour first: reLaunching to the current route never returns).
export async function relaunchHome(mp, homeRoute = HOME) {
  const current = await bounded(mp.currentPage(), 10000, 'currentPage')
  if (current && current.path === homeRoute) {
    await bounded(mp.callWxMethod('reLaunch', { url: '/pages/settings/settings' }), 20000, 'reLaunch detour')
    await sleep(800)
  }
  await bounded(mp.callWxMethod('reLaunch', { url: `/${homeRoute}` }), 20000, `reLaunch ${homeRoute}`)
  const deadline = Date.now() + 15000
  while (Date.now() < deadline) {
    const page = await bounded(mp.currentPage(), 10000, 'currentPage')
    if (page && page.path === homeRoute) return
    await sleep(300)
  }
  throw new StandinTimeout(`route ${homeRoute} not reached`)
}
