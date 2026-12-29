const REGEX_PRECEDING_KEYWORDS = new Set([
  'return', 'case', 'throw', 'else', 'in', 'of', 'typeof', 'void', 'delete', 'new', 'yield', 'await'
])

// 剥离 JS/WXS 注释，并可选把字符串、正则与模板静态文本段内容替换为空格（保留行号、引号与模板 ${...} 表达式代码），
// 避免注释或日志字符串误报，同时不制造模板插值盲区。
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

module.exports = { stripJsComments }
