const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')

const repo = path.resolve(__dirname, '..')
const cli = path.join(repo, 'tests', 'impeccableDetect.mjs')
const stub = path.join(repo, 'tests', 'fixtures', 'impeccable-detector-stub.mjs')

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'minmin-impeccable-detector-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return {
    dir,
    out: path.join(dir, 'shims'),
    capture: path.join(dir, 'calls.jsonl')
  }
}

function run(args, env = {}) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, ...env }
  })
}

test('WXML targets are converted into explicit HTML coverage before detection', t => {
  const { out, capture } = fixture(t)
  const result = run([
    '--target', 'pages',
    '--launcher', stub,
    '--out', out
  ], { IMPECCABLE_STUB_CAPTURE: capture })

  assert.equal(result.status, 0, result.stderr || result.stdout)
  const report = JSON.parse(result.stdout)
  // 每个 app.json 路由生成一页 shim；pages/shared/*.wxml 不是路由，是各页引用的共享模板，原地展开进引用它的页面
  const routes = JSON.parse(fs.readFileSync(path.join(repo, 'app.json'), 'utf8')).pages
  const wxmlCount = fs.readdirSync(path.join(repo, 'pages'), { recursive: true }).filter(file => file.endsWith('.wxml')).length
  assert.equal(report.coverage.scanKind, 'wxml-shim')
  assert.equal(report.coverage.generatedHtml, routes.length)
  assert.equal(report.coverage.inlinedWxml.includes('pages/shared/aurora.wxml'), false)
  assert.ok(report.coverage.inlinedWxml.includes('pages/shared/confirmation-sheet.wxml'))
  assert.ok(report.coverage.inlinedWxml.includes('pages/shared/nav-bar.wxml'))
  assert.equal(report.coverage.sourceWxml, wxmlCount)
  assert.equal(wxmlCount, routes.length + report.coverage.inlinedWxml.length, 'every WXML is a route page or an inlined fragment')
  assert.deepEqual(report.coverage.extensions, ['.wxml', '.wxss'])
  assert.equal(report.findings.count, 0)

  const calls = fs.readFileSync(capture, 'utf8').trim().split('\n').map(JSON.parse)
  assert.deepEqual(calls, [['detect', '--json', out]])
  const shims = fs.readdirSync(out).filter(file => file.endsWith('.html')).map(file => fs.readFileSync(path.join(out, file), 'utf8'))
  assert.equal(shims.length, routes.length)
  assert.equal(shims.some(html => /pages\/shared\/aurora\.wxml/.test(html)), false)
  const withBottomSheets = shims.filter(html => html.includes('class="sheet-host'))
  assert.equal(withBottomSheets.length, 5, 'home, both edit pages, settings and bind include the shared bottom-sheet shell')
})

test('WXML include fragments expand in place and preserve data-src traceability to fragment lines', t => {
  const { dir, out, capture } = fixture(t)
  const projectRoot = path.join(dir, 'synthetic-app')
  fs.mkdirSync(path.join(projectRoot, 'pages', 'home'), { recursive: true })
  fs.mkdirSync(path.join(projectRoot, 'pages', 'plain'), { recursive: true })
  fs.mkdirSync(path.join(projectRoot, 'pages', 'shared'), { recursive: true })
  fs.writeFileSync(path.join(projectRoot, 'app.json'), JSON.stringify({
    pages: ['pages/home/home', 'pages/plain/plain']
  }, null, 2))
  fs.writeFileSync(path.join(projectRoot, 'app.wxss'), 'page { background: #0A1B1B; }\n')
  fs.writeFileSync(path.join(projectRoot, 'pages', 'shared', 'banner.wxml'), [
    '<!-- synthetic shared include fragment -->',
    '<view class="banner-note"><text class="banner-copy">hello</text></view>'
  ].join('\n'))
  fs.writeFileSync(path.join(projectRoot, 'pages', 'home', 'home.wxml'), [
    '<view class="page">',
    '  <include src="/pages/shared/banner.wxml" />',
    '</view>'
  ].join('\n'))
  fs.writeFileSync(path.join(projectRoot, 'pages', 'plain', 'plain.wxml'), '<view class="page"><text>plain</text></view>\n')

  const result = run([
    '--root', projectRoot,
    '--target', 'pages',
    '--launcher', stub,
    '--out', out
  ], { IMPECCABLE_STUB_CAPTURE: capture })

  assert.equal(result.status, 0, result.stderr || result.stdout)
  const report = JSON.parse(result.stdout)
  assert.equal(report.coverage.sourceWxml, 3)
  assert.equal(report.coverage.generatedHtml, 2)
  assert.deepEqual(report.coverage.inlinedWxml, ['pages/shared/banner.wxml'])

  const homeHtml = fs.readFileSync(path.join(out, 'home-home.html'), 'utf8')
  const plainHtml = fs.readFileSync(path.join(out, 'plain-plain.html'), 'utf8')
  assert.match(homeHtml, /<div class="banner-note" data-src="pages\/shared\/banner\.wxml:2">/)
  assert.match(homeHtml, /<span class="banner-copy" data-src="pages\/shared\/banner\.wxml:2">hello<\/span>/)
  assert.doesNotMatch(plainHtml, /banner-note|pages\/shared\/banner\.wxml/)
})

test('a target without recognizable WXML fails closed instead of reporting a clean scan', t => {
  const { out, capture } = fixture(t)
  const result = run([
    '--target', 'app.json',
    '--launcher', stub,
    '--out', out
  ], { IMPECCABLE_STUB_CAPTURE: capture })

  assert.equal(result.status, 1)
  assert.match(result.stderr, /no WXML markup/i)
  assert.equal(fs.existsSync(capture), false)
})

test('detector findings keep exit 2 and return a bounded rule summary', t => {
  const { out, capture } = fixture(t)
  const result = run([
    '--target', 'pages',
    '--launcher', stub,
    '--out', out
  ], { IMPECCABLE_STUB_CAPTURE: capture, IMPECCABLE_STUB_FINDINGS: '1' })

  assert.equal(result.status, 2, result.stderr)
  const report = JSON.parse(result.stdout)
  assert.equal(report.findings.count, 2)
  assert.deepEqual(report.findings.byRule, { 'dark-glow': 1, 'side-tab': 1 })
  assert.equal(report.findings.file, path.join(out, 'findings.json'))
  const saved = JSON.parse(fs.readFileSync(report.findings.file, 'utf8'))
  assert.equal(saved.length, 2)
})

test('Windows cmd launchers preserve detector arguments', { skip: process.platform !== 'win32' }, t => {
  const { out, capture } = fixture(t)
  const launcher = path.join(repo, 'tests', 'fixtures', 'impeccable-detector-stub.cmd')
  const result = run([
    '--target', 'pages',
    '--launcher', launcher,
    '--out', out
  ], { IMPECCABLE_STUB_CAPTURE: capture })

  assert.equal(result.status, 0, result.stderr || result.stdout)
  const calls = fs.readFileSync(capture, 'utf8').trim().split('\n').map(JSON.parse)
  assert.deepEqual(calls, [['detect', '--json', out]])
})

test('default launcher auto-discovers an installed user skill and fails closed when absent', t => {
  const { dir, out, capture } = fixture(t)
  const emptyHome = path.join(dir, 'empty-home')
  fs.mkdirSync(emptyHome, { recursive: true })
  const missing = run(['--target', 'pages', '--out', out], {
    IMPECCABLE_LAUNCHER: '',
    IMPECCABLE_SKILL_HOME: emptyHome
  })
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /Pass --launcher or set IMPECCABLE_LAUNCHER/)

  const scriptName = process.platform === 'win32' ? 'impeccable.cmd' : 'impeccable'
  const skillScripts = path.join(dir, 'skill-home', '.gemini', 'config', 'skills', 'impeccable', 'scripts')
  fs.mkdirSync(skillScripts, { recursive: true })
  const launcherPath = path.join(skillScripts, scriptName)
  if (process.platform === 'win32') {
    fs.writeFileSync(launcherPath, `@echo off\r\n"${process.execPath}" "${stub}" %*\r\n`)
  } else {
    fs.writeFileSync(launcherPath, `#!/bin/sh\nexec "${process.execPath}" "${stub}" "$@"\n`)
    fs.chmodSync(launcherPath, 0o755)
  }

  const discovered = run(['--target', 'pages', '--out', out], {
    IMPECCABLE_LAUNCHER: '',
    IMPECCABLE_SKILL_HOME: path.join(dir, 'skill-home'),
    IMPECCABLE_STUB_CAPTURE: capture
  })
  assert.equal(discovered.status, 0, discovered.stderr || discovered.stdout)
  const calls = fs.readFileSync(capture, 'utf8').trim().split('\n').map(JSON.parse)
  assert.deepEqual(calls, [['detect', '--json', out]])
})
