#!/usr/bin/env node

const fs = require('node:fs')
const path = require('node:path')
const { TextDecoder } = require('node:util')

const USAGE = 'node tests/tools/ticketClosureEvidence.cjs --root <repo> --commit <40hex> --files <comma-separated Markdown paths> [--expect-current-images N]'
const MAX_FAILURES = 50

class UsageError extends Error {}

function parseArgs(argv) {
  const options = { expectCurrentImages: null }
  const seen = new Set()
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]
    if (!['--root', '--commit', '--files', '--expect-current-images'].includes(flag)) {
      throw new UsageError(`unknown argument: ${flag}`)
    }
    if (seen.has(flag)) throw new UsageError(`duplicate argument: ${flag}`)
    seen.add(flag)
    if (index + 1 >= argv.length) throw new UsageError(`missing value for ${flag}`)
    const value = argv[++index]
    if (flag === '--root') options.root = value
    else if (flag === '--commit') options.commit = value
    else if (flag === '--files') options.files = value
    else options.expectCurrentImages = value
  }
  if (!options.root || !options.files || !options.commit) throw new UsageError('--root, --commit and --files are required')
  if (!/^[0-9a-fA-F]{40}$/.test(options.commit)) throw new UsageError('--commit must be exactly 40 hexadecimal characters')
  const files = options.files.split(',')
  if (files.some(file => !file.trim())) throw new UsageError('--files must contain non-empty paths')
  options.files = files.map(file => path.resolve(file.trim()))
  options.root = path.resolve(options.root)
  options.commit = options.commit.toLowerCase()
  if (options.expectCurrentImages !== null) {
    if (!/^(?:0|[1-9][0-9]*)$/.test(options.expectCurrentImages)) throw new UsageError('--expect-current-images must be a non-negative integer')
    options.expectCurrentImages = Number(options.expectCurrentImages)
    if (!Number.isSafeInteger(options.expectCurrentImages)) throw new UsageError('--expect-current-images is too large')
  }
  return options
}

function readUtf8(file) {
  return new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(file)).replace(/^\uFEFF/, '')
}

function safeRelative(root, encoded, allowedRoot) {
  let relative
  try {
    relative = decodeURIComponent(encoded)
  } catch {
    throw new Error('invalid percent-encoding')
  }
  if (!relative.startsWith(`${allowedRoot}/`) || relative.includes('\\') || relative.includes('\0')) {
    throw new Error(`path must stay under ${allowedRoot}/`)
  }
  const segments = relative.split('/')
  if (segments.some(segment => !segment || segment === '.' || segment === '..' || segment.includes(':'))) {
    throw new Error('unsafe path segments')
  }
  const resolved = path.resolve(root, ...segments)
  const rel = path.relative(root, resolved)
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('path escapes repository root')
  return { relative, resolved }
}

function extractTests(source) {
  const entries = []
  const lines = source.split(/\r?\n/)
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    if (/^\s*(?:\/\/|\/\*|\*)/.test(line)) continue
    const match = /^\s*test\s*\(\s*(['"`])/.exec(line)
    if (!match) continue
    const quote = match[1]
    let title = ''
    let closed = false
    for (let cursor = match[0].length; cursor < line.length; cursor += 1) {
      const char = line[cursor]
      if (char === '\\') {
        title += char + (line[cursor + 1] || '')
        cursor += 1
        continue
      }
      if (char === quote) {
        closed = true
        break
      }
      title += char
    }
    if (closed && !(quote === '`' && title.includes('${'))) entries.push({ title, line: index + 1 })
  }
  return entries
}

function bounded(value, limit = 300) {
  const text = String(value)
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text
}

function run(options) {
  const report = {
    checkedFiles: options.files.length,
    namedTests: 0,
    images: 0,
    currentLinks: 0,
    failures: [],
    commit: options.commit
  }
  let omittedFailures = 0
  const fail = failure => {
    if (report.failures.length < MAX_FAILURES) {
      const clean = {}
      for (const [key, value] of Object.entries(failure)) {
        clean[key] = typeof value === 'string' ? bounded(value) : value
      }
      report.failures.push(clean)
    } else omittedFailures += 1
  }
  try {
    if (!fs.statSync(options.root).isDirectory()) throw new Error('repository root is not a directory')
  } catch (error) {
    fail({ type: 'root-read', root: options.root, message: error.message })
    return report
  }
  const sourceCache = new Map()
  const namedKeys = new Set()
  const imageKeys = new Set()
  const linkPattern = /https:\/\/github\.com\/[^\s/]+\/[^\s/]+\/blob\/([0-9a-fA-F]{40})\/([^\s#)]+)#L([1-9][0-9]*)|https:\/\/raw\.githubusercontent\.com\/[^\s/]+\/[^\s/]+\/([0-9a-fA-F]{40})\/([^\s)#]+)/g

  for (const markdownFile of options.files) {
    let markdown
    try {
      markdown = readUtf8(markdownFile)
    } catch (error) {
      fail({ type: 'markdown-read', file: markdownFile, message: error.message })
      continue
    }
    report.currentLinks += (markdown.match(/\[current 图\]\(/g) || []).length
    for (const match of markdown.matchAll(linkPattern)) {
      if (match[1]) {
        const before = markdown.slice(markdown.lastIndexOf('\n', match.index - 1) + 1, match.index)
        const names = [...before.matchAll(/`([^`\r\n]+)`/g)]
        if (!names.length) continue
        const nameMatch = names[names.length - 1]
        const name = nameMatch[1].trim()
        if (
          /^[0-9a-fA-F]{40}$|^[0-9a-fA-F]{64}$/.test(name) ||
          /^(?:tests|docs|pages|utils|cloudfunctions|feat|fix|spec|ticket|main|origin)[\\/]/.test(name)
        ) continue
        const between = before.slice(nameMatch.index + nameMatch[0].length)
        if (between.includes('http') || /[。；;]/.test(between)) continue
        const key = `${markdownFile}\0${match[0]}\0${name}`
        if (namedKeys.has(key)) continue
        namedKeys.add(key)
        report.namedTests += 1
        const expectedLine = Number(match[3])
        if (match[1].toLowerCase() !== options.commit) {
          fail({ type: 'test-commit', file: markdownFile, test: name, expectedCommit: options.commit, actualCommit: match[1].toLowerCase(), expectedLine, actualLine: null })
          continue
        }
        let target
        try {
          target = safeRelative(options.root, match[2], 'tests')
        } catch (error) {
          fail({ type: 'test-path', file: markdownFile, test: name, message: error.message, expectedLine, actualLine: null })
          continue
        }
        let entries
        if (sourceCache.has(target.resolved)) {
          entries = sourceCache.get(target.resolved)
        } else {
          try {
            entries = { tests: extractTests(readUtf8(target.resolved)) }
          } catch (error) {
            entries = { error: error.message }
          }
          sourceCache.set(target.resolved, entries)
        }
        if (entries.error) {
          fail({ type: 'test-source-read', file: markdownFile, test: name, source: target.relative, message: entries.error, expectedLine, actualLine: null })
          continue
        }
        const matches = entries.tests.filter(entry => entry.title === name)
        if (!matches.length) {
          fail({ type: 'named-test-missing', file: markdownFile, test: name, source: target.relative, expectedLine, actualLine: null })
        } else if (!matches.some(entry => entry.line === expectedLine)) {
          fail({ type: 'named-test-line', file: markdownFile, test: name, source: target.relative, expectedLine, actualLine: matches[0].line })
        }
      } else {
        const key = `${markdownFile}\0${match[0]}`
        if (imageKeys.has(key)) continue
        imageKeys.add(key)
        report.images += 1
        if (match[4].toLowerCase() !== options.commit) {
          fail({ type: 'image-commit', file: markdownFile, url: match[0], expectedCommit: options.commit, actualCommit: match[4].toLowerCase() })
          continue
        }
        let target
        try {
          const decoded = decodeURIComponent(match[5])
          const allowedRoot = decoded.startsWith('docs/evidence/') ? 'docs/evidence' : decoded.startsWith('images/') ? 'images' : null
          if (!allowedRoot) throw new Error('image path must stay under docs/evidence/ or images/')
          target = safeRelative(options.root, match[5], allowedRoot)
          const stat = fs.statSync(target.resolved)
          if (!stat.isFile()) throw new Error('image is not a regular file')
          const realRoot = fs.realpathSync(options.root)
          const realFile = fs.realpathSync(target.resolved)
          const rel = path.relative(realRoot, realFile)
          if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('image escapes repository root')
        } catch (error) {
          fail({ type: 'image', file: markdownFile, image: target ? target.relative : match[5], message: error.message })
        }
      }
    }
  }

  if (options.expectCurrentImages !== null && report.currentLinks !== options.expectCurrentImages) {
    fail({ type: 'current-image-count', expected: options.expectCurrentImages, actual: report.currentLinks })
  }
  if (omittedFailures) report.failuresTruncated = omittedFailures
  if (!report.failures.length && !omittedFailures) {
    report.counts = {
      checkedFiles: report.checkedFiles,
      namedTests: report.namedTests,
      images: report.images,
      currentLinks: report.currentLinks
    }
  }
  return report
}

function main() {
  let exitCode = 0
  let report
  try {
    const options = parseArgs(process.argv.slice(2))
    report = run(options)
    exitCode = report.failures.length || report.failuresTruncated ? 1 : 0
  } catch (error) {
    if (error instanceof UsageError) {
      report = { error: bounded(error.message), usage: USAGE }
      exitCode = 2
    } else {
      report = { error: bounded(error.message) }
      exitCode = 1
    }
  }
  process.stdout.write(`${JSON.stringify(report)}\n`)
  process.exitCode = exitCode
}

main()
