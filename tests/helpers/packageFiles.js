const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

// 微信开发者工具内置的上传后缀白名单；.md、.mjs、.yml 等不在其中，不会上传。
// 口径（as of 2026-10-10，开发者工具 2.02.2609231）见 docs/devtools-verification.md「代码质量扫描口径」。
const UPLOAD_EXTS = new Set([
  '.wxml', '.wxss', '.wxs', '.png', '.jpg', '.jpeg', '.gif', '.svg',
  '.js', '.json', '.cer', '.mp3', '.aac', '.m4a', '.mp4', '.wav',
  '.ogg', '.silk', '.wasm', '.br', '.cur', '.ico', '.skel', '.crt', '.cert'
])

// 上传包内需要做静态源码与文案扫描的前端文本后缀。
const TEXT_PACKAGE_EXTS = new Set(['.wxml', '.js', '.wxs', '.wxss', '.json'])

const DEFAULT_IGNORED_DIRS = new Set(['node_modules', '.git', '.svn'])

function readProjectConfig(rootDir) {
  return JSON.parse(fs.readFileSync(path.join(rootDir, 'project.config.json'), 'utf8'))
}

// 与开发者工具的 packOptions 规则同义：按小写路径匹配，folder 匹配目录前缀，prefix/suffix 匹配文件名。
function ignoredByPackOptions(relPath, config) {
  const normalized = String(relPath).replace(/\\/g, '/').replace(/^\/+/, '')
  const file = '/' + normalized.toLowerCase()
  const base = file.slice(file.lastIndexOf('/') + 1)
  const rules = (config && config.packOptions && Array.isArray(config.packOptions.ignore))
    ? config.packOptions.ignore
    : []
  return rules.some(rule => {
    const value = String(rule.value || '').toLowerCase()
    switch (rule.type) {
      case 'folder': return file.startsWith('/' + value.replace(/^\/+|\/+$/g, '') + '/')
      case 'file': return file === '/' + value.replace(/^\/+/, '')
      case 'prefix': return base.startsWith(value)
      case 'suffix': return base.endsWith(value)
      default: throw new Error(`packOptions.ignore type "${rule.type}" is not modelled; extend tests/helpers/packageFiles.js`)
    }
  })
}

function compareRel(a, b) {
  return a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0
}

function listTrackedPaths(rootDir) {
  const result = spawnSync('git', ['ls-files', '-z'], { cwd: rootDir, encoding: 'utf8' })
  if (result.status !== 0 || result.error) {
    throw new Error(`git ls-files failed: ${result.error ? result.error.message : result.stderr.trim()}`)
  }
  return result.stdout.split('\0').filter(Boolean)
}

function hasIgnoredAncestor(rel, config) {
  const parts = rel.split('/')
  let prefix = ''
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (DEFAULT_IGNORED_DIRS.has(parts[i])) return true
    prefix = prefix ? `${prefix}/${parts[i]}` : parts[i]
    if (ignoredByPackOptions(`${prefix}/`, config)) return true
  }
  return false
}

function listPackagedFiles(rootDir, { config = readProjectConfig(rootDir), tracked = false } = {}) {
  const cloudRoot = String(config.cloudfunctionRoot || '').replace(/^\/+|\/+$/g, '')
  const files = []

  if (tracked) {
    for (const rawRel of listTrackedPaths(rootDir)) {
      const rel = rawRel.replace(/\\/g, '/').replace(/^\/+/, '')
      if (!rel || hasIgnoredAncestor(rel, config)) continue
      if (cloudRoot && (rel === cloudRoot || rel.startsWith(`${cloudRoot}/`))) continue
      if (!UPLOAD_EXTS.has(path.posix.extname(rel).toLowerCase())) continue
      if (ignoredByPackOptions(rel, config)) continue
      const abs = path.join(rootDir, rel)
      let stat
      try {
        stat = fs.lstatSync(abs)
      } catch {
        continue
      }
      if (stat.isSymbolicLink() || !stat.isFile()) continue
      files.push({ rel, size: stat.size })
    }
    return files.sort(compareRel)
  }

  const walk = dir => {
    for (const entry of fs.readdirSync(path.join(rootDir, dir), { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue
      const rel = dir ? `${dir}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        if (!DEFAULT_IGNORED_DIRS.has(entry.name) && rel !== cloudRoot && !ignoredByPackOptions(`${rel}/`, config)) {
          walk(rel)
        }
      } else if (entry.isFile() && UPLOAD_EXTS.has(path.extname(entry.name).toLowerCase()) && !ignoredByPackOptions(rel, config)) {
        files.push({ rel, size: fs.statSync(path.join(rootDir, rel)).size })
      }
    }
  }
  walk('')
  return files.sort(compareRel)
}

function loadPackagedFiles(rootDir, options = {}) {
  return listPackagedFiles(rootDir, options).map(({ rel }) => {
    const ext = path.posix.extname(rel).toLowerCase()
    const content = TEXT_PACKAGE_EXTS.has(ext)
      ? fs.readFileSync(path.join(rootDir, rel), 'utf8')
      : null
    return { file: rel, content }
  })
}

module.exports = {
  UPLOAD_EXTS,
  TEXT_PACKAGE_EXTS,
  DEFAULT_IGNORED_DIRS,
  readProjectConfig,
  ignoredByPackOptions,
  listPackagedFiles,
  loadPackagedFiles
}
