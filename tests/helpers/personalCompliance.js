const path = require('node:path')
const { stripJsComments } = require('./jsComments')

const COMPLIANCE_RULES = Object.freeze({
  NO_TEXTAREA: 'no-textarea',
  NO_WECHAT_SHARE: 'no-wechat-share',
  NO_RETIRED_SHARE_ASSETS: 'no-retired-share-assets',
  NO_RETIRED_SOCIAL_UGC_COPY: 'no-retired-social-ugc-copy'
})

const TEXTAREA_PATTERN = /<\s*textarea(?=[\s/>]|$)/gi

const WECHAT_SHARE_PATTERNS = [
  /\bopen-type\s*=\s*(?:"(?:\s*share\s*|[^"]*\{\{[\s\S]*?\}\}[^"]*)"|'(?:\s*share\s*|[^']*\{\{[\s\S]*?\}\}[^']*)'|share(?=[\s/>]|$)|\{\{[\s\S]*?\}\})/gi,
  /\bonShareAppMessage\b/g,
  /\bonShareTimeline\b/g,
  /\bonAddToFavorites\b/g,
  /\b(?:wx\s*\.\s*)?showShareMenu\b/g,
  /\b(?:wx\s*\.\s*)?updateShareMenu\b/g,
  /\b(?:wx\s*\.\s*)?showShareImageMenu\b/g,
  /\b(?:wx\s*\.\s*)?shareFileMessage\b/g,
  /\b(?:wx\s*\.\s*)?shareVideoMessage\b/g
]

const RETIRED_SHARE_ASSET_PATH_PATTERNS = [
  /(?:^|\/)roomshare\.js$/i,
  /(?:^|\/)memoryeditorlayout\.js$/i,
  /(?:^|\/)invite-card\.[a-z0-9]+$/i
]

const RETIRED_SHARE_ASSET_REF_PATTERNS = [
  /\broomShare\b/gi,
  /\bmemoryEditorLayout\b/gi,
  /invite-card(?:\.[a-z0-9]+)?/gi
]

const RETIRED_SOCIAL_UGC_COPY_PATTERNS = [
  /两个人的专属空间/g,
  /发给\s*TA/g,
  /已与\s*TA\s*共享/g,
  /共同点滴/g,
  /我记的/g,
  /TA\s*记的/g,
  /记下想留住的小事/g,
  /补充一点实际情况/g,
  /未写正文/g,
  /TA\s*还没加入/g,
  /TA\s*已加入/g,
  /把这一份温柔[，,]?\s*留给我们/g,
  /再发邀请/g,
  /分享没有完成/g,
  /重试分享/g
]

function normalizeFilePath(file) {
  return String(file || '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '')
}

function maskPreservingNewlines(text) {
  return text.replace(/[^\n]/g, ' ')
}

function stripComplianceComments(file, content) {
  const ext = path.posix.extname(file).toLowerCase()
  if (ext === '.js' || ext === '.wxs') {
    return stripJsComments(content)
  }
  if (ext === '.wxss') {
    return content.replace(/\/\*[\s\S]*?\*\//g, maskPreservingNewlines)
  }
  if (ext === '.wxml') {
    const noHtmlComments = content.replace(/<!--[\s\S]*?-->/g, maskPreservingNewlines)
    return noHtmlComments.replace(/(<wxs\b[^>]*>)([\s\S]*?)(<\/wxs\s*>)/gi, (_, open, body, close) => (
      `${open}${stripJsComments(body)}${close}`
    ))
  }
  return content
}

function collectPatternMatches(text, patterns) {
  const matches = []
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      matches.push(match[0])
    }
  }
  return matches
}

function compareViolations(a, b) {
  if (a.file !== b.file) return a.file < b.file ? -1 : 1
  if (a.rule !== b.rule) return a.rule < b.rule ? -1 : 1
  return a.match < b.match ? -1 : a.match > b.match ? 1 : 0
}

function scanPersonalCompliance(files) {
  const violations = []
  const seen = new Set()

  const addViolation = (file, rule, match) => {
    const key = `${file}\0${rule}\0${match}`
    if (seen.has(key)) return
    seen.add(key)
    violations.push({ file, rule, match })
  }

  for (const entry of files) {
    const file = normalizeFilePath(entry && entry.file)
    if (!file) continue
    if (RETIRED_SHARE_ASSET_PATH_PATTERNS.some(pattern => pattern.test(file))) {
      addViolation(file, COMPLIANCE_RULES.NO_RETIRED_SHARE_ASSETS, file)
    }

    const ext = path.posix.extname(file).toLowerCase()
    const content = entry && typeof entry.content === 'string' ? entry.content : null
    if (content === null) continue

    const scannable = stripComplianceComments(file, content)
    if (ext === '.wxml') {
      for (const match of collectPatternMatches(scannable, [TEXTAREA_PATTERN])) {
        addViolation(file, COMPLIANCE_RULES.NO_TEXTAREA, match)
      }
    }
    for (const match of collectPatternMatches(scannable, WECHAT_SHARE_PATTERNS)) {
      addViolation(file, COMPLIANCE_RULES.NO_WECHAT_SHARE, match)
    }
    for (const match of collectPatternMatches(scannable, RETIRED_SHARE_ASSET_REF_PATTERNS)) {
      addViolation(file, COMPLIANCE_RULES.NO_RETIRED_SHARE_ASSETS, match)
    }
    for (const match of collectPatternMatches(scannable, RETIRED_SOCIAL_UGC_COPY_PATTERNS)) {
      addViolation(file, COMPLIANCE_RULES.NO_RETIRED_SOCIAL_UGC_COPY, match)
    }
  }

  violations.sort(compareViolations)
  return { ok: violations.length === 0, violations }
}

function formatComplianceViolations(violations) {
  return violations.map(v => `${v.file} [${v.rule}]: ${v.match}`).join('\n')
}

module.exports = {
  COMPLIANCE_RULES,
  scanPersonalCompliance,
  formatComplianceViolations
}
