const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const util = require('../utils/util')
const { trackedFiles, pickTargets } = require('./tools/verify.cjs')

// 可执行架构护栏棘轮（#355 / Epic #354）：
// 把页面隔离、共享模板单向依赖、生产零循环依赖、零无主死导出、非周期模块解耦与跨层常量一致性钉进完整门禁。
// Epic #354 已将全部四份棘轮预算（页面隔离、共享方向、死导出、非周期耦合）彻底清零：
// 任何新增违规立即红灯；日常运行直接扫描磁盘生产文件（含未 git add 的新文件），pre-commit --tracked 时按索引隔离。

const repoRoot = path.join(__dirname, '..')

const SYNCED_ROOM_LIFECYCLE_CANONICAL = 'cloudfunctions/_shared/roomMembershipLifecycle.js'
const SYNCED_ROOM_LIFECYCLE_COPIES = [
  'cloudfunctions/createRoom/roomMembershipLifecycle.js',
  'cloudfunctions/joinRoom/roomMembershipLifecycle.js',
  'cloudfunctions/getMyRoom/roomMembershipLifecycle.js',
  'cloudfunctions/leaveRoom/roomMembershipLifecycle.js'
]

// 护栏 1 棘轮预算：页面层跨层绕过已由 #355 与 #356 全部清零（storageSync、clipboard、viewport、cloudApi、directCloudModule 恒为 0）。
const PAGE_ISOLATION_BUDGET = {}

// 护栏 2 棘轮预算：pages/shared/** 对具体业务页面目录的反向引用已由 #360 清零（恒为 0）。
const SHARED_DIRECTION_BUDGET = {}

// 护栏 4 棘轮预算：已由 #358 清零，任何新增无生产调用导出立即红灯（绝不移入 DEAD_EXPORT_EXEMPT）。
const DEAD_EXPORT_BUDGET = {}

// 护栏 4 显式例外：经实测核清的公开契约枚举或测试/投影 seam，按「文件 → 导出键 → 理由」登记。
const DEAD_EXPORT_EXEMPT = {
  'cloudfunctions/_shared/roomMembershipLifecycle.js': {
    createRandomRoomCode: '房间生命周期内部仍使用的云端辅助导出（非 #358 待删不可达死函数）',
    isDuplicateRoomCodeError: '房间生命周期内部仍使用的冲突识别导出（非 #358 待删不可达死函数）',
    normalizeRoomCode: '房间生命周期内部仍使用的房间码规范化导出（非 #358 待删不可达死函数）'
  },
  'cloudfunctions/dataOp/dataOpHandler.js': {
    ROOM_ERROR_CODES: 'dataOp 鉴权层公开的结构化错误码契约枚举'
  },
  'cloudfunctions/dataOp/roomRecords.js': {
    FLOW_VALUES: '云端经量允许值枚举，由 tests/room-records.test.js 与前端 cycle.js 对锁一致',
    SYMPTOM_VALUES: '云端症状允许值枚举，由 tests/room-records.test.js 与前端 cycle.js 对锁一致',
    PERIOD_STATUS_VALUES: '云端经期状态枚举，由 tests/room-records.test.js 校验契约一致',
    normalizeRecord: '云端记录归一化公开 seam（保留用于记录归一化与备注截断契约验证）'
  },
  'utils/calendarRowHeight.js': {
    CALENDAR_LEDGER: '首页几何账本与 WXSS 槽位对锁常量，由 tests/narrow-screen-geometry.test.js 与 tests/calendar-micro-labels.test.js 校验',
    CALENDAR_ROW_CAP_RPX: '首页行高上限常量，由 tests/calendar-micro-labels.test.js 与 WXSS 对锁',
    calendarCellContentMinRpx: '首页日历格最小内容高度投影 seam，由 tests/narrow-screen-geometry.test.js 验证'
  },
  'utils/chinaHolidays.js': {
    PUBLISHED_HOLIDAY_END_YEAR: '已发布节假日年份上界，由 tests/docs-index.test.js 与 tests/calendar-display.test.js 对锁文档与数据边界',
    PUBLISHED_HOLIDAY_RANGES: '已发布节假日原始范围表，由 tests/holiday-generator.test.js 校验离线生成一致性'
  },
  'utils/cycle.js': {
    SYMPTOM_OPTIONS: '前端症状允许值枚举，由 tests/room-records.test.js 与云端 SYMPTOM_VALUES 对锁一致'
  },
  'utils/homeCalendarState.js': {
    buildHomeQuickEntries: '首页快捷入口纯投影测试 seam，由 tests/home-calendar-state.test.js 与 tests/narrow-screen-geometry.test.js 验证'
  },
  'utils/recordDraft.js': {
    writeDraft: '草稿存储写入纯测试 seam，由 tests/record-draft.test.js 直接验证'
  },
  'utils/room.js': {
    createRoomSession: '可注入依赖的房间会话工厂 seam，由 tests/room-session.test.js 验证会话状态隔离'
  },
  'utils/roomAccessOutcome.js': {
    buildRoomRepairAction: '房间修复动作纯投影测试 seam，由 tests/room-access-outcome.test.js 直接验证'
  },
  'utils/safeArea.js': {
    getCapsuleRect: '胶囊矩形计算公开 seam，由 tests/narrow-screen-geometry.test.js 验证实测与兜底几何'
  },
  'utils/settingsFlow.js': {
    confirmExport: '导出确认面板纯 seam，由 tests/settings-flow.test.js 直接验证'
  },
  'utils/sheetLifecycle.js': {
    readReducedMotionProbe: '减弱动效探针纯解析 seam，由 tests/motion-performance.test.js 与 CSS 对锁',
    sheetTabBarAnimates: '弹层底栏动画纯策略 seam，由 tests/motion-performance.test.js 直接验证'
  }
}

// 护栏 5 目标与棘轮预算：已由 #359 清零，以下非周期模块及其传递依赖均不得到达 utils/cycle.js。
const NON_CYCLE_MODULES = [
  'pages/index/monthlyVinyl.js',
  'utils/calendarRowHeight.js',
  'utils/memoryMonthGroups.js',
  'utils/recordPresentation.js'
]
const CYCLE_COUPLING_BUDGET = []

const PAGE_ISOLATION_PATTERNS = {
  storageSync: /\bwx\s*\.\s*(?:get|set|remove)StorageSync\b/g,
  clipboard: /\bwx\s*\.\s*setClipboardData\b/g,
  viewport: /\bwx\s*\.\s*(?:getWindowInfo|getSystemInfoSync)\b/g,
  cloudApi: /\bwx\s*\.\s*cloud\b/g
}
const REGEX_PRECEDING_KEYWORDS = new Set(['return', 'case', 'throw', 'else', 'in', 'of', 'typeof', 'void', 'delete', 'new', 'yield', 'await'])

// 剥离 JS 注释，并可选把字符串、正则与模板静态文本段内容替换为空格（保留行号、引号与模板 ${...} 表达式代码），避免注释或日志字符串误报，同时不制造模板插值盲区。
function stripJsComments(source, { blankStrings = false } = {}) {
  let out = ''
  let state = 'code'
  let quote = ''
  let inRegexClass = false
  let regexAllowed = true
  const templateBraceDepths = []

  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i]
    const next = source[i + 1]
    if (state === 'code') {
      if (ch === '/' && next === '/') {
        state = 'line'
        out += '  '
        i += 1
      } else if (ch === '/' && next === '*') {
        state = 'block'
        out += '  '
        i += 1
      } else if (ch === '/' && regexAllowed) {
        state = 'regex'
        inRegexClass = false
        out += ch
      } else if (ch === '\'' || ch === '"') {
        state = 'string'
        quote = ch
        out += ch
        regexAllowed = false
      } else if (ch === '`') {
        state = 'template'
        out += ch
        regexAllowed = false
      } else if (ch === '{') {
        if (templateBraceDepths.length > 0) templateBraceDepths[templateBraceDepths.length - 1] += 1
        out += ch
        regexAllowed = true
      } else if (ch === '}') {
        if (templateBraceDepths.length > 0) {
          if (templateBraceDepths[templateBraceDepths.length - 1] === 0) {
            templateBraceDepths.pop()
            state = 'template'
            out += ch
            regexAllowed = false
            continue
          }
          templateBraceDepths[templateBraceDepths.length - 1] -= 1
        }
        out += ch
        regexAllowed = true
      } else {
        out += ch
        if (/\s/.test(ch)) continue
        if (/[A-Za-z_$]/.test(ch)) {
          let end = i + 1
          while (end < source.length && /[\w$]/.test(source[end])) end += 1
          const word = source.slice(i, end)
          out += source.slice(i + 1, end)
          i = end - 1
          regexAllowed = REGEX_PRECEDING_KEYWORDS.has(word)
        } else if (/\d/.test(ch) || ch === ')' || ch === ']') {
          regexAllowed = false
        } else {
          regexAllowed = true
        }
      }
    } else if (state === 'line') {
      if (ch === '\n') state = 'code'
      out += ch === '\n' ? ch : ' '
    } else if (state === 'block') {
      if (ch === '*' && next === '/') {
        state = 'code'
        out += '  '
        i += 1
      } else {
        out += ch === '\n' ? ch : ' '
      }
    } else if (state === 'regex') {
      if (ch === '\\') {
        out += blankStrings ? '  ' : ch + (next || '')
        i += 1
      } else if (ch === '[') {
        inRegexClass = true
        out += blankStrings ? ' ' : ch
      } else if (ch === ']') {
        inRegexClass = false
        out += blankStrings ? ' ' : ch
      } else if (ch === '/' && !inRegexClass) {
        state = 'code'
        regexAllowed = false
        out += ch
      } else {
        out += blankStrings && ch !== '\n' ? ' ' : ch
      }
    } else if (state === 'template') {
      if (ch === '\\') {
        out += blankStrings ? (' ' + (next === '\n' ? '\n' : ' ')) : (ch + (next || ''))
        i += 1
      } else if (ch === '`') {
        state = 'code'
        out += ch
        regexAllowed = false
      } else if (ch === '$' && next === '{') {
        templateBraceDepths.push(0)
        state = 'code'
        out += '${'
        regexAllowed = true
        i += 1
      } else {
        out += blankStrings && ch !== '\n' ? ' ' : ch
      }
    } else if (ch === '\\') {
      out += blankStrings ? (' ' + (next === '\n' ? '\n' : ' ')) : (ch + (next || ''))
      i += 1
    } else {
      if (ch === quote) {
        state = 'code'
        out += ch
      } else {
        out += blankStrings && ch !== '\n' ? ' ' : ch
      }
    }
  }
  if (state === 'block' || state === 'string' || state === 'template') {
    const label = state === 'block' ? '块注释' : state === 'template' ? '模板字符串' : '字符串'
    throw new Error(`源码在${label}中提前结束，无法做静态护栏分析`)
  }
  return out
}

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(repoRoot, relPath), 'utf8')
}

function resolveRepoRequire(fromFile, specifier, knownFiles) {
  if (!specifier || !specifier.startsWith('.')) return null
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), specifier))
  const candidates = [base, `${base}.js`, `${base}.cjs`, `${base}.mjs`, `${base}/index.js`]
  for (const candidate of candidates) {
    if (knownFiles ? knownFiles.has(candidate) : fs.existsSync(path.join(repoRoot, candidate))) {
      return candidate
    }
  }
  return null
}

function extractStaticRequires(fromFile, source, knownFiles) {
  const noComments = stripJsComments(source)
  const resolved = []
  for (const match of noComments.matchAll(/\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    const target = resolveRepoRequire(fromFile, match[1], knownFiles)
    if (target) resolved.push(target)
  }
  return resolved
}

// 护栏 1：扫描单个页面 JS 的跨层绕过计数
function scanPageIsolation(file, source, knownFiles) {
  const code = stripJsComments(source, { blankStrings: true })
  const counts = Object.fromEntries(
    Object.entries(PAGE_ISOLATION_PATTERNS).map(([key, pattern]) => [key, (code.match(pattern) || []).length])
  )
  counts.directCloudModule = extractStaticRequires(file, source, knownFiles)
    .filter(target => target === 'utils/cloud.js')
    .length
  return counts
}

// 护栏 1 补充：除 utils/wxWindow.js 外，前端生产代码均不得直调 wx.getWindowInfo / wx.getSystemInfoSync
function scanViewportBypass(sourcesMap) {
  const violations = []
  for (const [file, source] of sourcesMap.entries()) {
    if (file === 'utils/wxWindow.js') continue
    const code = stripJsComments(source, { blankStrings: true })
    const hits = code.match(PAGE_ISOLATION_PATTERNS.viewport) || []
    if (hits.length > 0) violations.push(`${file} (${hits.length})`)
  }
  return violations.sort()
}

// 护栏 2：扫描 pages/shared/** 中指向非 shared 业务页面目录的反向依赖
function stripSharedComments(file, source) {
  if (file.endsWith('.wxml')) return source.replace(/<!--[\s\S]*?-->/g, '')
  if (file.endsWith('.wxss')) return source.replace(/\/\*[\s\S]*?\*\//g, '')
  return stripJsComments(source)
}

function resolveSharedReference(fromFile, rawRef) {
  const cleaned = rawRef.trim().replace(/^['"]|['"]$/g, '').split(/[?#]/)[0]
  if (!cleaned || /^(?:https?:|data:|mailto:|tel:|#)/i.test(cleaned) || cleaned.includes('{{')) return null
  if (cleaned.startsWith('/')) return path.posix.normalize(cleaned.slice(1))
  if (!cleaned.startsWith('.')) return null
  return path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), cleaned))
}

function scanSharedDirection(file, source) {
  const stripped = stripSharedComments(file, source)
  const refs = new Set()
  const patterns = [
    /\b(?:src|href)\s*=\s*['"]([^'"]+)['"]/g,
    /@import\s+(?:url\(\s*)?['"]([^'"]+)['"]/g,
    /\burl\(\s*([^)]+?)\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g
  ]
  for (const pattern of patterns) {
    for (const match of stripped.matchAll(pattern)) {
      const resolved = resolveSharedReference(file, match[1])
      if (resolved && /^pages\/(?!shared\/)[^/]+\//.test(resolved)) refs.add(resolved)
    }
  }
  return [...refs].sort()
}

// 护栏 3：在静态 require 依赖图上检测循环依赖（规范化去重）
function findDependencyCycles(graph) {
  const nodes = [...graph.keys()].sort()
  const state = new Map() // 0/undefined = unvisited, 1 = visiting, 2 = done
  const stack = []
  const cycleSet = new Set()

  function canonicalize(cycleNodes) {
    let bestIndex = 0
    for (let i = 1; i < cycleNodes.length; i += 1) {
      if (cycleNodes[i] < cycleNodes[bestIndex]) bestIndex = i
    }
    const rotated = [...cycleNodes.slice(bestIndex), ...cycleNodes.slice(0, bestIndex)]
    return [...rotated, rotated[0]].join(' -> ')
  }

  function dfs(node) {
    state.set(node, 1)
    stack.push(node)
    const neighbors = [...new Set(graph.get(node) || [])].sort()
    for (const next of neighbors) {
      if (!graph.has(next)) continue
      const nextState = state.get(next)
      if (nextState === 1) {
        const start = stack.indexOf(next)
        cycleSet.add(canonicalize(stack.slice(start)))
      } else if (!nextState) {
        dfs(next)
      }
    }
    stack.pop()
    state.set(node, 2)
  }

  for (const node of nodes) {
    if (!state.get(node)) dfs(node)
  }
  return [...cycleSet].sort()
}

// 护栏 4：词法感知的顶层导出键解析（跳过嵌套对象/括号/字符串）与绑定感知的调用方使用表
function extractTopLevelExportKey(rawEntry, blankedEntry) {
  const trimmed = rawEntry.trim()
  if (!trimmed || trimmed.startsWith('...')) return null
  let braceDepth = 0
  let parenDepth = 0
  let bracketDepth = 0
  let colonIndex = -1
  for (let i = 0; i < blankedEntry.length; i += 1) {
    const ch = blankedEntry[i]
    if (ch === '{') braceDepth += 1
    else if (ch === '}') braceDepth -= 1
    else if (ch === '(') parenDepth += 1
    else if (ch === ')') parenDepth -= 1
    else if (ch === '[') bracketDepth += 1
    else if (ch === ']') bracketDepth -= 1
    else if (ch === ':' && braceDepth === 0 && parenDepth === 0 && bracketDepth === 0) {
      colonIndex = i
      break
    }
  }
  let candidate = ''
  if (colonIndex >= 0) {
    candidate = rawEntry.slice(0, colonIndex).trim()
  } else {
    const methodMatch = /^(?:async\s+|get\s+|set\s+)?([A-Za-z_$][\w$]*)\s*\(/.exec(trimmed)
    candidate = methodMatch ? methodMatch[1] : trimmed
  }
  return /^[A-Za-z_$][\w$]*$/.test(candidate) ? candidate : null
}

function parseModuleExports(source) {
  const noComments = stripJsComments(source)
  const blanked = stripJsComments(source, { blankStrings: true })
  const keys = []

  const exportMatches = [...blanked.matchAll(/(?:^|[^\w$.])module\.exports\s*=\s*\{/g)]
  if (exportMatches.length > 0) {
    const lastMatch = exportMatches[exportMatches.length - 1]
    const openBrace = lastMatch.index + lastMatch[0].length - 1
    let braceDepth = 1
    let parenDepth = 0
    let bracketDepth = 0
    let entryStart = openBrace + 1

    for (let i = openBrace + 1; i < blanked.length; i += 1) {
      const ch = blanked[i]
      if (ch === '{') braceDepth += 1
      else if (ch === '}') {
        braceDepth -= 1
        if (braceDepth === 0) {
          const key = extractTopLevelExportKey(noComments.slice(entryStart, i), blanked.slice(entryStart, i))
          if (key && !keys.includes(key)) keys.push(key)
          break
        }
      } else if (ch === '(') parenDepth += 1
      else if (ch === ')') parenDepth -= 1
      else if (ch === '[') bracketDepth += 1
      else if (ch === ']') bracketDepth -= 1
      else if (ch === ',' && braceDepth === 1 && parenDepth === 0 && bracketDepth === 0) {
        const key = extractTopLevelExportKey(noComments.slice(entryStart, i), blanked.slice(entryStart, i))
        if (key && !keys.includes(key)) keys.push(key)
        entryStart = i + 1
      }
    }
  }
  for (const match of blanked.matchAll(/(?:^|[^\w$.])(?:module\.)?exports\.([A-Za-z_$][\w$]*)\s*=/g)) {
    if (!keys.includes(match[1])) keys.push(match[1])
  }
  return keys.sort()
}

function collectUsedExports(sourcesMap, knownFiles) {
  const usedByTarget = new Map()
  const opaqueTargets = new Set()
  const mark = (target, key) => {
    if (!usedByTarget.has(target)) usedByTarget.set(target, new Set())
    usedByTarget.get(target).add(key)
  }

  for (const [fromFile, rawSource] of sourcesMap.entries()) {
    const noComments = stripJsComments(rawSource)
    const codeOnly = stripJsComments(rawSource, { blankStrings: true })

    // 1. 解构导入：const { a, b: c } = require('...')
    for (const match of noComments.matchAll(/(?:const|let|var)\s*\{([\s\S]*?)\}\s*=\s*require\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      const target = resolveRepoRequire(fromFile, match[2], knownFiles)
      if (!target) continue
      for (const part of match[1].split(',')) {
        const trimmed = part.trim()
        if (!trimmed) continue
        if (trimmed.startsWith('...')) { opaqueTargets.add(target); continue }
        const key = trimmed.split(/[:=]/)[0].trim()
        if (/^[A-Za-z_$][\w$]*$/.test(key)) mark(target, key)
      }
    }

    // 2. 直接属性读取：require('...').foo
    for (const match of noComments.matchAll(/\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)\s*\.\s*([A-Za-z_$][\w$]*)/g)) {
      const target = resolveRepoRequire(fromFile, match[1], knownFiles)
      if (target) mark(target, match[2])
    }

    // 3. 命名空间导入：const mod = require('...')，追踪 mod.prop、解构与本地 DI 默认值重绑定
    for (const match of noComments.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*require\s*\(\s*['"]([^'"]+)['"]\s*\)(?!\s*\.)/g)) {
      const alias = match[1]
      const target = resolveRepoRequire(fromFile, match[2], knownFiles)
      if (!target) continue
      const aliases = new Set([alias])
      const rebindRe = new RegExp(`(?:const|let|var)\\s+([A-Za-z_$][\\w$]*)\\s*=[^;{}]*?(?:\\|\\||\\?\\?|\\:)[\\s\\n]*${alias}\\b(?!\\s*[.(])`, 'g')
      for (const rebind of codeOnly.matchAll(rebindRe)) aliases.add(rebind[1])

      for (const name of aliases) {
        const propRe = new RegExp(`\\b${name}\\s*\\.\\s*([A-Za-z_$][\\w$]*)`, 'g')
        for (const prop of codeOnly.matchAll(propRe)) mark(target, prop[1])

        const destrRe = new RegExp(`\\{([^}]*)\\}\\s*=\\s*${name}\\b`, 'g')
        for (const destr of codeOnly.matchAll(destrRe)) {
          for (const part of destr[1].split(',')) {
            const trimmed = part.trim()
            if (!trimmed) continue
            if (trimmed.startsWith('...')) { opaqueTargets.add(target); continue }
            const key = trimmed.split(/[:=]/)[0].trim()
            if (/^[A-Za-z_$][\w$]*$/.test(key)) mark(target, key)
          }
        }

        if (new RegExp(`\\.\\.\\.${name}\\b(?!\\s*[.(])|Object\\.(?:keys|values|entries|assign)\\(\\s*${name}\\b(?!\\s*[.(])`).test(codeOnly)) {
          opaqueTargets.add(target)
        }
      }
    }
  }

  return { usedByTarget, opaqueTargets }
}

function scanDeadExports(sourcesMap, targetFiles, { canonicalCopies = {} } = {}) {
  const knownFiles = new Set(sourcesMap.keys())
  const { usedByTarget, opaqueTargets } = collectUsedExports(sourcesMap, knownFiles)
  const copySet = new Set(Object.keys(canonicalCopies))

  // 将同步部署副本（如四个房间生命周期云函数副本）的生产调用归并回唯一权威源
  for (const [copyFile, canonicalFile] of Object.entries(canonicalCopies)) {
    const copyUsed = usedByTarget.get(copyFile)
    if (copyUsed) {
      if (!usedByTarget.has(canonicalFile)) usedByTarget.set(canonicalFile, new Set())
      for (const key of copyUsed) usedByTarget.get(canonicalFile).add(key)
    }
    if (opaqueTargets.has(copyFile)) opaqueTargets.add(canonicalFile)
  }

  const unusedByFile = {}
  const copyExportDrift = []
  for (const [copyFile, canonicalFile] of Object.entries(canonicalCopies)) {
    if (!sourcesMap.has(copyFile) || !sourcesMap.has(canonicalFile)) continue
    const copyExports = parseModuleExports(sourcesMap.get(copyFile))
    const canonicalExports = parseModuleExports(sourcesMap.get(canonicalFile))
    if (JSON.stringify(copyExports) !== JSON.stringify(canonicalExports)) {
      copyExportDrift.push(`${copyFile} 导出键与 ${canonicalFile} 不一致`)
    }
  }

  for (const file of [...targetFiles].sort()) {
    if (copySet.has(file)) continue
    const exported = parseModuleExports(sourcesMap.get(file))
    if (!exported.length || opaqueTargets.has(file)) continue
    const used = usedByTarget.get(file) || new Set()
    const unused = exported.filter(key => !used.has(key))
    if (unused.length) unusedByFile[file] = unused
  }

  return { unusedByFile, copyExportDrift }
}

// 护栏 5：检查指定非周期模块的完整传递依赖闭包是否到达 utils/cycle.js
function scanCycleCoupling(sourcesMap, targetFiles) {
  const knownFiles = new Set(sourcesMap.keys())
  const coupled = []
  for (const file of targetFiles) {
    if (!sourcesMap.has(file)) continue
    const visited = new Set([file])
    const queue = [file]
    let reachesCycle = false
    while (queue.length && !reachesCycle) {
      const current = queue.shift()
      if (!sourcesMap.has(current)) continue
      for (const dep of extractStaticRequires(current, sourcesMap.get(current), knownFiles)) {
        if (dep === 'utils/cycle.js') {
          reachesCycle = true
          break
        }
        if (!visited.has(dep)) {
          visited.add(dep)
          queue.push(dep)
        }
      }
    }
    if (reachesCycle) coupled.push(file)
  }
  return coupled.sort()
}

// 护栏 6a：月滑动阈值一致性（index.wxml 内联 monthSwipe WXS 与 util.decideMonthSwipe 行为阈值对锁）
function checkMonthSwipeConsistency(indexWxmlSource, decideMonthSwipe) {
  const wxsMatch = /<wxs\b[^>]*module=["']monthSwipe["'][^>]*>([\s\S]*?)<\/wxs>/.exec(indexWxmlSource)
  if (!wxsMatch) return { ok: false, errors: ['pages/index/index.wxml 缺少内联 monthSwipe WXS 模块'] }
  const swipeMatch = /\bvar\s+SWIPE_PX\s*=\s*(\d+)\b/.exec(stripJsComments(wxsMatch[1]))
  if (!swipeMatch) return { ok: false, errors: ['monthSwipe WXS 中未找到 var SWIPE_PX = <整数>'] }
  const swipePx = Number(swipeMatch[1])
  const errors = []
  if (!(swipePx > 0)) errors.push(`SWIPE_PX 必须为正整数，当前为 ${swipePx}`)
  if (decideMonthSwipe(swipePx, 0) !== 'none') {
    errors.push(`decideMonthSwipe(${swipePx}, 0) 应返回 none，说明 utils/util.js 阈值小于 WXS SWIPE_PX=${swipePx}`)
  }
  if (decideMonthSwipe(-swipePx, 0) !== 'none') {
    errors.push(`decideMonthSwipe(${-swipePx}, 0) 应返回 none，说明 utils/util.js 负向阈值小于 WXS SWIPE_PX=${swipePx}`)
  }
  if (decideMonthSwipe(swipePx + 1, 0) !== 'prev') {
    errors.push(`decideMonthSwipe(${swipePx + 1}, 0) 应返回 prev，说明 utils/util.js 阈值大于 WXS SWIPE_PX=${swipePx}`)
  }
  if (decideMonthSwipe(-(swipePx + 1), 0) !== 'next') {
    errors.push(`decideMonthSwipe(${-(swipePx + 1)}, 0) 应返回 next，说明 utils/util.js 负向阈值大于 WXS SWIPE_PX=${swipePx}`)
  }
  return { ok: errors.length === 0, swipePx, errors }
}

// 护栏 6b：前后端备注字数上限一致性（云端 roomRecords、前端计数与截断、双编辑页 textarea maxlength）
function checkNoteLimitConsistency({
  cloudRoomRecordsSource,
  recordCommandsSource,
  memoryEditJsSource,
  memoryEditWxmlSource,
  periodEditWxmlSource
}) {
  const errors = []
  const limits = []

  const cloudNoComments = stripJsComments(cloudRoomRecordsSource)
  const cloudMatch = /\bconst\s+MAX_NOTE_LENGTH\s*=\s*(\d+)\b/.exec(cloudNoComments)
  if (!cloudMatch) errors.push('cloudfunctions/dataOp/roomRecords.js 未找到 MAX_NOTE_LENGTH 常量')
  else limits.push({ source: 'cloudfunctions/dataOp/roomRecords.js (MAX_NOTE_LENGTH)', value: Number(cloudMatch[1]) })

  const commandsNoComments = stripJsComments(recordCommandsSource)
  const commandsConstMatch = /\bconst\s+(?:NOTE_LIMIT|MAX_NOTE_LENGTH)\s*=\s*(\d+)\b/.exec(commandsNoComments)
  const memoryJsNoComments = stripJsComments(memoryEditJsSource)
  const memoryConstMatch = /\bconst\s+(?:NOTE_LIMIT|MAX_NOTE_LENGTH)\s*=\s*(\d+)\b/.exec(memoryJsNoComments)

  if (memoryConstMatch) {
    limits.push({ source: 'pages/memory/edit/edit.js (NOTE_LIMIT)', value: Number(memoryConstMatch[1]) })
  }
  if (commandsConstMatch) {
    limits.push({ source: 'utils/recordCommands.js (NOTE_LIMIT/MAX_NOTE_LENGTH)', value: Number(commandsConstMatch[1]) })
  }
  if (!memoryConstMatch && !commandsConstMatch) {
    errors.push('前端缺少备注截断上限常量（pages/memory/edit/edit.js 或 utils/recordCommands.js 均未声明 NOTE_LIMIT/MAX_NOTE_LENGTH）')
  }

  const counterMatch = /noteCountText[\s\S]*?\/\s*(?:(\d+)|\$\{\s*(NOTE_LIMIT|MAX_NOTE_LENGTH)\s*\})/.exec(commandsNoComments)
  if (!counterMatch) {
    errors.push('utils/recordCommands.js 未找到 noteCountText 的字数上限分母')
  } else if (counterMatch[1]) {
    limits.push({ source: 'utils/recordCommands.js (noteCountText)', value: Number(counterMatch[1]) })
  } else if (commandsConstMatch) {
    limits.push({ source: `utils/recordCommands.js (noteCountText -> ${counterMatch[2]})`, value: Number(commandsConstMatch[1]) })
  } else {
    errors.push(`utils/recordCommands.js 的 noteCountText 引用了 ${counterMatch[2]} 但未在同文件定义常量`)
  }

  for (const [label, wxml] of [
    ['pages/memory/edit/edit.wxml', memoryEditWxmlSource],
    ['pages/period/edit/edit.wxml', periodEditWxmlSource]
  ]) {
    const textareaMatch = /<textarea\b[^>]*\bmaxlength=["'](\d+)["']/.exec(wxml)
    if (!textareaMatch) errors.push(`${label} 的 textarea 缺少数字 maxlength`)
    else limits.push({ source: `${label} (textarea maxlength)`, value: Number(textareaMatch[1]) })
  }

  const distinct = [...new Set(limits.map(item => item.value))]
  if (distinct.length > 1) {
    errors.push(`前后端备注字数上限不一致：${limits.map(item => `${item.source}=${item.value}`).join(', ')}`)
  }
  if (distinct.length === 1 && !(distinct[0] > 0)) {
    errors.push(`备注字数上限必须为正整数，当前为 ${distinct[0]}`)
  }

  return { ok: errors.length === 0, limit: distinct.length === 1 ? distinct[0] : null, limits, errors }
}

function walkRepoFiles(rootDir, startDirs, predicate) {
  const out = []
  const walk = relDir => {
    const absDir = path.join(rootDir, relDir)
    if (!fs.existsSync(absDir)) return
    for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === '.scratch') continue
        walk(path.posix.join(relDir, entry.name))
      } else if (entry.isFile()) {
        const rel = path.posix.join(relDir, entry.name)
        if (predicate(rel)) out.push(rel)
      }
    }
  }
  for (const dir of startDirs) walk(dir)
  return out.sort()
}

function discoverProductionJsFiles(rootDir = repoRoot, { tracked = process.env.MINMIN_VERIFY_TRACKED === '1' } = {}) {
  const isProdJs = file =>
    (file === 'app.js' || /^(?:pages|utils|cloudfunctions)\/.+\.js$/.test(file)) &&
    file !== 'utils/__captureProbe.js'
  if (tracked) return trackedFiles(rootDir).filter(isProdJs).sort()
  const files = []
  if (fs.existsSync(path.join(rootDir, 'app.js'))) files.push('app.js')
  files.push(...walkRepoFiles(rootDir, ['pages', 'utils', 'cloudfunctions'], isProdJs))
  return files.sort()
}

function discoverSharedFiles(rootDir = repoRoot, { tracked = process.env.MINMIN_VERIFY_TRACKED === '1' } = {}) {
  const isShared = file => /^pages\/shared\/.+\.(?:wxml|wxss|wxs|js)$/.test(file)
  if (tracked) return trackedFiles(rootDir).filter(isShared).sort()
  return walkRepoFiles(rootDir, ['pages/shared'], isShared)
}

function loadProductionJs(rootDir = repoRoot, options) {
  const files = discoverProductionJsFiles(rootDir, options)
  return new Map(files.map(file => [file, fs.readFileSync(path.join(rootDir, file), 'utf8')]))
}

function isDeadExportTarget(file) {
  return /^(?:utils|pages|cloudfunctions)\/.+\.js$/.test(file) &&
    !/^cloudfunctions\/[^/]+\/index\.js$/.test(file)
}

// ============================================================================
// 仓库实时架构护栏检查（全部自动随 npm run verify 执行）
// ============================================================================

test('guardrail 1: pages stay isolated from storage, clipboard, viewport, wx.cloud and direct utils/cloud (ratchet)', () => {
  const allProd = loadProductionJs()
  const knownFiles = new Set(allProd.keys())
  const pageFiles = [...allProd.keys()].filter(file => /^pages\/.+\.js$/.test(file)).sort()
  assert.ok(pageFiles.length > 0)

  const drift = []
  const keys = [...Object.keys(PAGE_ISOLATION_PATTERNS), 'directCloudModule']
  for (const file of pageFiles) {
    const counts = scanPageIsolation(file, allProd.get(file), knownFiles)
    for (const key of keys) {
      const actual = counts[key]
      const budget = (PAGE_ISOLATION_BUDGET[file] && PAGE_ISOLATION_BUDGET[file][key]) || 0
      if (actual > budget) {
        drift.push(`${file} ${key}: ${actual} > 预算 ${budget}（禁止新增页面层跨层直调，请改经 utils/ 唯一归属模块）`)
      } else if (actual < budget) {
        drift.push(`${file} ${key}: ${actual} < 预算 ${budget}（清理有进展，请调低或删除 PAGE_ISOLATION_BUDGET 中的对应项）`)
      }
    }
  }
  assert.deepEqual(drift, [])

  // 视口兼容接缝已在 #355 彻底收口：除 utils/wxWindow.js 外，任何前端生产文件都不得再直调 wx.getWindowInfo / wx.getSystemInfoSync。
  const frontendSources = new Map(
    [...allProd.entries()].filter(([file]) => file === 'app.js' || /^(?:pages|utils)\/.+\.js$/.test(file))
  )
  assert.deepEqual(
    scanViewportBypass(frontendSources),
    [],
    '视口直调预算已归零：所有窗口与安全区查询必须经 utils/wxWindow.js'
  )
})

test('guardrail 2: pages/shared/** never depends upward on concrete page directories (ratchet)', () => {
  const sharedFiles = discoverSharedFiles()
  assert.ok(sharedFiles.length > 0)

  const drift = []
  for (const file of sharedFiles) {
    const actual = scanSharedDirection(file, readRepoFile(file))
    const budget = [...(SHARED_DIRECTION_BUDGET[file] || [])].sort()
    const added = actual.filter(ref => !budget.includes(ref))
    const removed = budget.filter(ref => !actual.includes(ref))
    if (added.length) {
      drift.push(`${file} 新增共享层反向引用：${added.join(', ')}`)
    }
    if (removed.length) {
      drift.push(`${file} 已消除反向引用 ${removed.join(', ')}，请收紧或删除 SHARED_DIRECTION_BUDGET`)
    }
  }
  assert.deepEqual(drift, [])
})

test('guardrail 3: production JS dependency graph has zero circular dependencies', () => {
  const allProd = loadProductionJs()
  const knownFiles = new Set(allProd.keys())
  const graph = new Map()
  for (const [file, source] of allProd.entries()) {
    graph.set(file, extractStaticRequires(file, source, knownFiles))
  }
  assert.deepEqual(findDependencyCycles(graph), [], '生产模块依赖图不允许出现循环依赖')
})

test('guardrail 4: utils, pages helpers and cloudfunctions modules have zero ownerless dead exports (ratchet)', () => {
  const allProd = loadProductionJs()
  const targetFiles = [...allProd.keys()].filter(isDeadExportTarget)
  const canonicalCopies = Object.fromEntries(
    SYNCED_ROOM_LIFECYCLE_COPIES.map(copy => [copy, SYNCED_ROOM_LIFECYCLE_CANONICAL])
  )
  const { unusedByFile, copyExportDrift } = scanDeadExports(allProd, targetFiles, { canonicalCopies })
  assert.deepEqual(copyExportDrift, [])

  const drift = []
  const allCheckedFiles = new Set([...Object.keys(unusedByFile), ...Object.keys(DEAD_EXPORT_BUDGET)])
  for (const file of [...allCheckedFiles].sort()) {
    const exempt = DEAD_EXPORT_EXEMPT[file] || {}
    const actual = (unusedByFile[file] || []).filter(key => !exempt[key]).sort()
    const budget = [...(DEAD_EXPORT_BUDGET[file] || [])].sort()
    const added = actual.filter(key => !budget.includes(key))
    const removed = budget.filter(key => !actual.includes(key))
    if (added.length) {
      drift.push(`${file} 新增无生产调用导出：${added.join(', ')}（如非公开契约/测试 seam 请收私或删除）`)
    }
    if (removed.length) {
      drift.push(`${file} 已清理死导出 ${removed.join(', ')}，请从 DEAD_EXPORT_BUDGET 中移除`)
    }
  }
  assert.deepEqual(drift, [])
})

test('guardrail 5: non-cycle presentation and geometry modules do not require utils/cycle.js directly or transitively (ratchet)', () => {
  const allProd = loadProductionJs()
  const actual = scanCycleCoupling(allProd, NON_CYCLE_MODULES)
  const budget = [...CYCLE_COUPLING_BUDGET].sort()
  const added = actual.filter(file => !budget.includes(file))
  const removed = budget.filter(file => !actual.includes(file))
  assert.deepEqual(added, [], `以下非周期模块新增了对 utils/cycle.js 的直接或传递耦合：${added.join(', ')}`)
  assert.deepEqual(removed, [], `以下模块已解耦 utils/cycle.js，请从 CYCLE_COUPLING_BUDGET 移除：${removed.join(', ')}`)
})

test('guardrail 6: cross-layer month swipe threshold and 500-char note limit stay aligned', () => {
  const swipe = checkMonthSwipeConsistency(readRepoFile('pages/index/index.wxml'), util.decideMonthSwipe)
  assert.equal(swipe.ok, true, swipe.errors.join('\n'))
  assert.equal(swipe.swipePx, 48)

  const note = checkNoteLimitConsistency({
    cloudRoomRecordsSource: readRepoFile('cloudfunctions/dataOp/roomRecords.js'),
    recordCommandsSource: readRepoFile('utils/recordCommands.js'),
    memoryEditJsSource: readRepoFile('pages/memory/edit/edit.js'),
    memoryEditWxmlSource: readRepoFile('pages/memory/edit/edit.wxml'),
    periodEditWxmlSource: readRepoFile('pages/period/edit/edit.wxml')
  })
  assert.equal(note.ok, true, note.errors.join('\n'))
  assert.equal(note.limit, 500)
})

test('guardrail budgets and exemptions stay clean, tracked, non-overlapping and accurately justified', () => {
  const tracked = trackedFiles(repoRoot)
  const allTracked = new Set(tracked)
  const allProd = loadProductionJs()
  assert.ok(
    pickTargets(tracked).tests.includes('tests/architecture-guardrails.test.js'),
    'tests/architecture-guardrails.test.js 必须被 tests/tools/verify.cjs 自动发现执行'
  )

  const targetFiles = [...allProd.keys()].filter(isDeadExportTarget)
  const canonicalCopies = Object.fromEntries(
    SYNCED_ROOM_LIFECYCLE_COPIES.map(copy => [copy, SYNCED_ROOM_LIFECYCLE_CANONICAL])
  )
  const { unusedByFile } = scanDeadExports(allProd, targetFiles, { canonicalCopies })

  for (const [file, counts] of Object.entries(PAGE_ISOLATION_BUDGET)) {
    assert.ok(allTracked.has(file), `${file} 不是已追踪页面文件，请删除预算`)
    assert.ok(Object.keys(counts).length > 0, `${file} 的 PAGE_ISOLATION_BUDGET 为空，请删除该键`)
    for (const [key, value] of Object.entries(counts)) {
      assert.ok(key in PAGE_ISOLATION_PATTERNS || key === 'directCloudModule', `未知页面隔离规则 ${key}`)
      assert.notEqual(key, 'viewport', '视口直调预算必须保持为 0，不得重新加入 PAGE_ISOLATION_BUDGET')
      assert.notEqual(key, 'cloudApi', 'wx.cloud 直调预算必须保持为 0，不得重新加入 PAGE_ISOLATION_BUDGET')
      assert.ok(value > 0, `${file}.${key} 预算必须为正整数，清零后直接删除`)
    }
  }

  for (const [file, refs] of Object.entries(SHARED_DIRECTION_BUDGET)) {
    assert.ok(allTracked.has(file), `${file} 不是已追踪共享文件，请删除预算`)
    assert.ok(Array.isArray(refs) && refs.length > 0, `${file} 的 SHARED_DIRECTION_BUDGET 为空，请删除该键`)
  }

  for (const [file, keys] of Object.entries(DEAD_EXPORT_BUDGET)) {
    assert.ok(allProd.has(file), `${file} 不是已追踪生产模块，请删除死导出预算`)
    assert.ok(Array.isArray(keys) && keys.length > 0, `${file} 的 DEAD_EXPORT_BUDGET 为空，请删除该键`)
    const exported = new Set(parseModuleExports(allProd.get(file)))
    for (const key of keys) {
      assert.ok(exported.has(key), `${file} 已不再导出 ${key}，请从 DEAD_EXPORT_BUDGET 移除`)
      assert.ok(!(DEAD_EXPORT_EXEMPT[file] && DEAD_EXPORT_EXEMPT[file][key]), `${file}.${key} 不能同时位于 BUDGET 与 EXEMPT`)
    }
  }

  for (const [file, reasons] of Object.entries(DEAD_EXPORT_EXEMPT)) {
    assert.ok(allProd.has(file), `${file} 不是已追踪生产模块，请删除死导出例外`)
    const exported = new Set(parseModuleExports(allProd.get(file)))
    const unusedSet = new Set(unusedByFile[file] || [])
    for (const [key, reason] of Object.entries(reasons)) {
      assert.ok(exported.has(key), `${file} 已不再导出 ${key}，请从 DEAD_EXPORT_EXEMPT 移除`)
      assert.ok(unusedSet.has(key), `${file}.${key} 已有生产调用方，不再需要 DEAD_EXPORT_EXEMPT 例外`)
      assert.ok(typeof reason === 'string' && reason.trim().length > 0, `${file}.${key} 例外必须写明理由`)
    }
  }

  for (const file of CYCLE_COUPLING_BUDGET) {
    assert.ok(NON_CYCLE_MODULES.includes(file), `${file} 不在 NON_CYCLE_MODULES 列表中`)
  }
})

// ============================================================================
// 合成违规样例单元测试（证明六类护栏检测器对坏输入可靠报错，不是空绿断言）
// ============================================================================

test('synthetic violations: page isolation and viewport bypass detectors flag real leaks and ignore comments/strings', () => {
  const knownFiles = new Set(['pages/demo/demo.js', 'utils/cloud.js', 'utils/wxWindow.js', 'utils/safeArea.js'])
  const leakyPage = [
    "const cloud = require('../../utils/cloud')",
    '// wx.getStorageSync("ignored") wx.getWindowInfo() require("../../utils/cloud")',
    'const logText = "wx.setClipboardData wx.cloud.callFunction"',
    'const re = /wx\\.getWindowInfo\\(\\)/',
    'const v = wx.getStorageSync("k")',
    'const templated = `prefix ${wx.getStorageSync("tpl")} ${(() => { const inner = { a: `nested ${wx.setStorageSync("nested", 1)}` }; return inner })()} wx.getStorageSync("static")`',
    'wx.setStorageSync("k", v)',
    'wx.removeStorageSync("k")',
    'wx.setClipboardData({ data: "hi" })',
    'wx.getWindowInfo()',
    'wx.getSystemInfoSync()',
    'wx.cloud.callFunction({ name: "dataOp" })'
  ].join('\n')

  assert.deepEqual(scanPageIsolation('pages/demo/demo.js', leakyPage, knownFiles), {
    storageSync: 5,
    clipboard: 1,
    viewport: 2,
    cloudApi: 1,
    directCloudModule: 1
  })

  const cleanPage = [
    "const { getViewportMetrics } = require('../../utils/wxWindow')",
    '// wx.getWindowInfo() only in comment',
    'const metrics = getViewportMetrics()'
  ].join('\n')
  assert.deepEqual(scanPageIsolation('pages/demo/demo.js', cleanPage, knownFiles), {
    storageSync: 0,
    clipboard: 0,
    viewport: 0,
    cloudApi: 0,
    directCloudModule: 0
  })

  assert.deepEqual(
    scanViewportBypass(new Map([
      ['utils/wxWindow.js', 'wx.getWindowInfo(); wx.getSystemInfoSync()'],
      ['utils/safeArea.js', 'const x = wx.getSystemInfoSync()'],
      ['pages/index/index.js', 'const y = wx.getWindowInfo()']
    ])),
    ['pages/index/index.js (1)', 'utils/safeArea.js (1)']
  )
})

test('synthetic violations: shared direction detector flags upward page imports across WXML/WXSS/WXS and allows shared/utils', () => {
  const badWxml = [
    '<!-- <import src="../index/commented.wxml" /> -->',
    '<import src="/pages/shared/brand-hearts.wxml" />',
    '<wxs module="drag" src="../../utils/sheetDrag.wxs"></wxs>',
    '<wxs module="bad1" src="../index/vinylTouch.wxs"></wxs>',
    '<include src="/pages/settings/help.wxml" />'
  ].join('\n')
  assert.deepEqual(
    scanSharedDirection('pages/shared/sheet.wxml', badWxml),
    ['pages/index/vinylTouch.wxs', 'pages/settings/help.wxml']
  )

  const badWxss = [
    '/* @import "../bind/ignored.wxss"; */',
    '@import "./nav-bar.wxss";',
    '@import "../period/period.wxss";'
  ].join('\n')
  assert.deepEqual(scanSharedDirection('pages/shared/sheet.wxss', badWxss), ['pages/period/period.wxss'])

  const badWxs = "var x = require('../bind/helper.wxs')"
  assert.deepEqual(scanSharedDirection('pages/shared/helper.wxs', badWxs), ['pages/bind/helper.wxs'])
})

test('synthetic violations: dependency cycle detector flags 2-node, 3-node and self cycles while allowing DAG diamonds', () => {
  const dag = new Map([
    ['app.js', ['utils/a.js', 'utils/b.js']],
    ['utils/a.js', ['utils/c.js']],
    ['utils/b.js', ['utils/c.js']],
    ['utils/c.js', []]
  ])
  assert.deepEqual(findDependencyCycles(dag), [])

  const cyclic = new Map([
    ['utils/a.js', ['utils/b.js']],
    ['utils/b.js', ['utils/a.js']],
    ['utils/x.js', ['utils/y.js']],
    ['utils/y.js', ['utils/z.js']],
    ['utils/z.js', ['utils/x.js']],
    ['utils/self.js', ['utils/self.js']]
  ])
  assert.deepEqual(findDependencyCycles(cyclic), [
    'utils/a.js -> utils/b.js -> utils/a.js',
    'utils/self.js -> utils/self.js',
    'utils/x.js -> utils/y.js -> utils/z.js -> utils/x.js'
  ])
})

test('synthetic violations: dead export detector catches unused exports and forwarding shells with binding-aware precision', () => {
  const sources = new Map([
    ['utils/coverage.js', 'module.exports = { getPeriodStatus }'],
    ['utils/cycle.js', 'module.exports = { predict, getPeriodStatus, deadExport }'],
    ['utils/room.js', 'module.exports = { getCode, leaveRoom, unusedRoomHelper }'],
    ['utils/util.js', 'module.exports = { formatDate, deadConst }'],
    ['utils/consumer.js', [
      "const cycle = require('./cycle')",
      "const coverage = require('./coverage')",
      "const defaultRoom = require('./room')",
      "const util = require('./util')",
      'function run(options = {}) {',
      '  const session = options.session || defaultRoom',
      '  const value = options.flag ? { a: 1 } : util.formatDate()',
      '  const copy = { ...value, ...util.formatDate() }',
      '  return [copy, cycle.predict(), coverage.getPeriodStatus(), session.getCode(), session.leaveRoom()]',
      '}',
      'module.exports = { run }'
    ].join('\n')],
    ['pages/home/home.js', "const { run } = require('../../utils/consumer'); run()"]
  ])

  const { unusedByFile } = scanDeadExports(sources, ['utils/coverage.js', 'utils/cycle.js', 'utils/room.js', 'utils/util.js', 'utils/consumer.js'])
  assert.deepEqual(unusedByFile, {
    'utils/cycle.js': ['deadExport', 'getPeriodStatus'],
    'utils/room.js': ['unusedRoomHelper'],
    'utils/util.js': ['deadConst']
  })

  // Nested object literals inside module.exports must not produce ghost keys or mask trailing dead exports,
  // and page helper modules under pages/**/*.js must also be checked for dead exports.
  const nestedAndPageSources = new Map([
    ['utils/ledger.js', [
      'module.exports = {',
      '  usedHelper() { return { brace: "}" } },',
      '  NESTED_LEDGER: {',
      '    alpha: 1,',
      '    deep: { beta: 2, text: "a, b, }" }',
      '  },',
      '  trailingDeadExport: 42',
      '}'
    ].join('\n')],
    ['pages/index/helper.js', 'module.exports = { usedPageHelper: 1, deadPageHelper: 2 }'],
    ['pages/index/index.js', [
      "const { usedHelper } = require('../../utils/ledger')",
      "const { usedPageHelper } = require('./helper')",
      'Page({ run() { return [usedHelper(), usedPageHelper] } })'
    ].join('\n')]
  ])
  assert.deepEqual(
    parseModuleExports(nestedAndPageSources.get('utils/ledger.js')),
    ['NESTED_LEDGER', 'trailingDeadExport', 'usedHelper']
  )
  assert.deepEqual(
    scanDeadExports(nestedAndPageSources, ['utils/ledger.js', 'pages/index/helper.js', 'pages/index/index.js']).unusedByFile,
    {
      'pages/index/helper.js': ['deadPageHelper'],
      'utils/ledger.js': ['NESTED_LEDGER', 'trailingDeadExport']
    }
  )
})

test('synthetic violations: cycle coupling detector flags direct and transitive requires of utils/cycle.js', () => {
  const bad = new Map([
    ['utils/cycle.js', 'module.exports = {}'],
    ['utils/bridge.js', "const cycle = require('./cycle'); module.exports = { cycle }"],
    ['utils/recordPresentation.js', 'module.exports = {}'],
    ['pages/index/monthlyVinyl.js', "const { format } = require('../../utils/cycle')"],
    ['utils/calendarRowHeight.js', "const { format } = require('./recordPresentation')"],
    ['utils/memoryMonthGroups.js', "const bridge = require('./bridge')"]
  ])
  assert.deepEqual(
    scanCycleCoupling(bad, [
      'pages/index/monthlyVinyl.js',
      'utils/calendarRowHeight.js',
      'utils/memoryMonthGroups.js',
      'utils/recordPresentation.js'
    ]),
    ['pages/index/monthlyVinyl.js', 'utils/memoryMonthGroups.js']
  )
})

test('synthetic violations: cross-layer swipe threshold and note limit checks fail on any mismatch', () => {
  const wxml48 = '<wxs module="monthSwipe">var SWIPE_PX = 48</wxs>'
  const wxml64 = '<wxs module="monthSwipe">var SWIPE_PX = 64</wxs>'
  assert.equal(checkMonthSwipeConsistency(wxml48, util.decideMonthSwipe).ok, true)
  assert.equal(checkMonthSwipeConsistency(wxml64, util.decideMonthSwipe).ok, false)
  assert.equal(checkMonthSwipeConsistency('<view></view>', util.decideMonthSwipe).ok, false)

  const driftedDecider = dx => (Math.abs(dx) > 32 ? (dx < 0 ? 'next' : 'prev') : 'none')
  assert.equal(checkMonthSwipeConsistency(wxml48, driftedDecider).ok, false)

  const alignedNoteInputs = {
    cloudRoomRecordsSource: 'const MAX_NOTE_LENGTH = 500',
    recordCommandsSource: 'const out = { noteCountText: n >= 350 ? `${n} / 500` : "" }',
    memoryEditJsSource: 'const NOTE_LIMIT = 500',
    memoryEditWxmlSource: '<textarea maxlength="500" />',
    periodEditWxmlSource: '<textarea maxlength="500" />'
  }
  assert.equal(checkNoteLimitConsistency(alignedNoteInputs).ok, true)

  // 统一编辑页后（#357）：NOTE_LIMIT 收归 utils/recordCommands.js 且模板字符串引用该常量依然绿灯。
  assert.equal(checkNoteLimitConsistency({
    ...alignedNoteInputs,
    recordCommandsSource: 'const NOTE_LIMIT = 500\nconst out = { noteCountText: n >= 350 ? `${n} / ${NOTE_LIMIT}` : "" }',
    memoryEditJsSource: 'Page({})'
  }).ok, true)

  // 任一层改歪（云端、前端截断、计数器、任一 WXML maxlength）都必须红灯。
  assert.equal(checkNoteLimitConsistency({ ...alignedNoteInputs, cloudRoomRecordsSource: 'const MAX_NOTE_LENGTH = 400' }).ok, false)
  assert.equal(checkNoteLimitConsistency({ ...alignedNoteInputs, memoryEditJsSource: 'const NOTE_LIMIT = 600' }).ok, false)
  assert.equal(checkNoteLimitConsistency({ ...alignedNoteInputs, recordCommandsSource: 'const out = { noteCountText: `${n} / 450` }' }).ok, false)
  assert.equal(checkNoteLimitConsistency({ ...alignedNoteInputs, periodEditWxmlSource: '<textarea maxlength="300" />' }).ok, false)
})

test('synthetic violations: default on-disk discovery catches untracked production and shared files before git add', t => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'minmin-guardrail-disk-'))
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }))

  fs.mkdirSync(path.join(tempRoot, 'pages', 'untracked'), { recursive: true })
  fs.mkdirSync(path.join(tempRoot, 'pages', 'shared'), { recursive: true })
  fs.mkdirSync(path.join(tempRoot, 'utils'), { recursive: true })
  fs.mkdirSync(path.join(tempRoot, 'cloudfunctions', 'fn', 'node_modules', 'pkg'), { recursive: true })
  fs.writeFileSync(path.join(tempRoot, 'app.js'), 'App({})')
  fs.writeFileSync(path.join(tempRoot, 'pages', 'untracked', 'leak.js'), 'const x = wx.getStorageSync("k")')
  fs.writeFileSync(path.join(tempRoot, 'pages', 'shared', 'bad.wxml'), '<import src="../untracked/up.wxml" />')
  fs.writeFileSync(path.join(tempRoot, 'utils', '__captureProbe.js'), 'module.exports = { nonce: "ignored" }')
  fs.writeFileSync(path.join(tempRoot, 'cloudfunctions', 'fn', 'node_modules', 'pkg', 'dep.js'), 'module.exports = {}')

  const prod = loadProductionJs(tempRoot, { tracked: false })
  assert.deepEqual([...prod.keys()], ['app.js', 'pages/untracked/leak.js'])
  assert.equal(scanPageIsolation('pages/untracked/leak.js', prod.get('pages/untracked/leak.js'), new Set(prod.keys())).storageSync, 1)

  const shared = discoverSharedFiles(tempRoot, { tracked: false })
  assert.deepEqual(shared, ['pages/shared/bad.wxml'])
  assert.deepEqual(
    scanSharedDirection('pages/shared/bad.wxml', fs.readFileSync(path.join(tempRoot, 'pages/shared/bad.wxml'), 'utf8')),
    ['pages/untracked/up.wxml']
  )
})
