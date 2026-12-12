const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const { PUBLISHED_HOLIDAY_START_YEAR, PUBLISHED_HOLIDAY_END_YEAR } = require('../utils/chinaHolidays')

// 文档索引与代码对账：README 承诺每个模块的职责都在 CONTEXT.md 的 Technical Shape 一节，ADR 索引按每篇的标题链接它。
// 两处都曾悄悄落后于代码（2026-11-14 epic #189 收口时靠一次全文档审计才发现），这里把能机械判断的部分钉住；
// 句子是否仍符合代码属于评审判断，见 CODING_STANDARDS.md。
const repoRoot = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(repoRoot, file), 'utf8').replace(/\r\n/g, '\n')

function section(markdown, heading) {
  const start = markdown.indexOf(`\n## ${heading}\n`)
  assert.ok(start >= 0, `missing section ## ${heading}`)
  const end = markdown.indexOf('\n## ', start + 1)
  return markdown.slice(start, end < 0 ? undefined : end)
}

test('every utils module is named in CONTEXT.md Technical Shape', () => {
  const shape = section(read('CONTEXT.md'), 'Technical Shape')
  // The compile challenge is a generated, git-ignored diagnostic module; package-contents owns its release rejection.
  const modules = fs.readdirSync(path.join(repoRoot, 'utils')).filter(name => name.endsWith('.js') && name !== '__captureProbe.js')
  assert.ok(modules.length > 0)
  assert.deepEqual(modules.filter(name => !shape.includes(`utils/${name}`)), [], 'add each module above to CONTEXT.md Technical Shape with its responsibility')
})

test('the ADR index links every ADR under its own title', () => {
  const index = read('docs/adr/README.md')
  const adrs = fs.readdirSync(path.join(repoRoot, 'docs', 'adr')).filter(name => /^\d{4}-.+\.md$/.test(name))
  assert.ok(adrs.length > 0)
  const unlisted = adrs.filter(name => {
    const heading = read(`docs/adr/${name}`).match(/^# (?:ADR(?:-\d+)?:\s*)?(.+?)\s*$/m)
    return !heading || !index.includes(`[${name.slice(0, 4)} ${heading[1]}](${name})`)
  })
  assert.deepEqual(unlisted, [], 'link each ADR above from docs/adr/README.md as [NNNN <its # title>](<file>)')
})

test('every spec in docs/specs aligns frontmatter title with H1 and links ready-for-agent epics to GitHub Issues', () => {
  const specsDir = path.join(repoRoot, 'docs', 'specs')
  const specs = fs.readdirSync(specsDir).filter(name => name.endsWith('.md')).sort()
  assert.ok(specs.length > 0)
  const violations = []
  for (const name of specs) {
    const raw = read(`docs/specs/${name}`)
    if (!raw.endsWith('\n') || raw.endsWith('\n\n')) {
      violations.push(`${name}: must end with exactly one trailing newline`)
    }
    const header = /^---\n([\s\S]+?)\n---\n\n# (.+)\n\n([^\n]+)/.exec(raw)
    if (!header) {
      violations.push(`${name}: missing frontmatter or top-level # heading`)
      continue
    }
    const [, frontmatter, h1, firstMetaLine] = header
    if (!/^type:\s*(?:spec|reference)\s*$/m.test(frontmatter)) {
      violations.push(`${name}: frontmatter must declare type: spec (or reference)`)
    }
    if (!frontmatter.includes(`title: "${h1}"`)) {
      violations.push(`${name}: frontmatter title must match "# ${h1}"`)
    }
    if (!/^intent:\s*"\S[\s\S]*?"\s*$/m.test(frontmatter)) {
      violations.push(`${name}: frontmatter must declare a non-empty quoted intent`)
    }
    if (/^label:\s*ready-for-agent\s*$/m.test(frontmatter)) {
      const epicMatch = /^\*\*Issue:\*\* \[#(\d+)\]\(https:\/\/github\.com\/Baker4real\/minmin-calendar\/issues\/\1\)$/.exec(firstMetaLine)
      if (!epicMatch) {
        violations.push(`${name}: ready-for-agent epic replica must follow H1 with **Issue:** [#<n>](https://github.com/Baker4real/minmin-calendar/issues/<n>)`)
      } else {
        const breakdownHeading = '\n## 拆分记录（仓库副本独有，不在父票正文里）\n'
        const breakdownIndex = raw.indexOf(breakdownHeading)
        if (breakdownIndex >= 0) {
          const breakdown = raw.slice(breakdownIndex + breakdownHeading.length)
          const linkedIssues = [...breakdown.matchAll(/https:\/\/github\.com\/Baker4real\/minmin-calendar\/issues\/(\d+)/g)]
            .map(match => match[1])
            .filter(id => id !== epicMatch[1])
          if (linkedIssues.length === 0) {
            violations.push(`${name}: 拆分记录 must link at least one sub-ticket GitHub Issue distinct from parent #${epicMatch[1]}`)
          }
          if (/(?<![\w/])#[0-2]\d\b/.test(breakdown)) {
            violations.push(`${name}: 拆分记录 must not leave raw two-digit #00-#29 ticket placeholders`)
          }
        }
      }
    }
  }
  assert.deepEqual(violations, [])
})

function breakdownBlockers(cell, maxCount) {
  if (cell === '无') return []
  return cell.split('、').flatMap(ref => {
    // 历史拆分表用 #100–#103 表示连续的直接依赖。
    const range = /^#(\d+)–#(\d+)$/.exec(ref)
    if (!range) return [ref]
    const length = Number(range[2]) - Number(range[1]) + 1
    if (length < 1 || length > maxCount) return [ref]
    return Array.from({ length }, (_, i) => `#${Number(range[1]) + i}`)
  }).sort()
}

test('every committed docs/specs/*.tickets.txt satisfies ticket hygiene and matches its companion spec replica', () => {
  const specsDir = path.join(repoRoot, 'docs', 'specs')
  const ticketFiles = fs.readdirSync(specsDir).filter(name => name.endsWith('.tickets.txt')).sort()
  assert.ok(ticketFiles.length > 0)
  const violations = []

  for (const name of ticketFiles) {
    const raw = read(`docs/specs/${name}`)
    if (!raw.endsWith('\n') || raw.endsWith('\n\n')) {
      violations.push(`${name}: must end with exactly one trailing newline`)
    }
    const companionName = name.replace(/\.tickets\.txt$/, '.md')
    const companionPath = path.join(specsDir, companionName)
    if (!fs.existsSync(companionPath)) {
      violations.push(`${name}: missing companion spec ${companionName}`)
      continue
    }
    const companion = read(`docs/specs/${companionName}`)
    const epicMatch = /\n\*\*Issue:\*\* \[#(\d+)\]\(https:\/\/github\.com\/Baker4real\/minmin-calendar\/issues\/\1\)\n/.exec(companion)
    const expectedParent = epicMatch ? `#${epicMatch[1]}` : null

    const blockMatches = [...raw.matchAll(/^=== (\d{2,}) ===\n/gm)]
    if (blockMatches.length === 0) {
      violations.push(`${name}: must contain at least one === NN === ticket block`)
      continue
    }
    if (blockMatches[0].index !== 0) {
      violations.push(`${name}: must start immediately with === 01 ===`)
    }

    const parsedTickets = []
    for (let index = 0; index < blockMatches.length; index += 1) {
      const id = blockMatches[index][1]
      const expectedId = String(index + 1).padStart(2, '0')
      if (id !== expectedId) {
        violations.push(`${name}: expected sequential block ${expectedId}, found ${id}`)
      }
      const blockStart = blockMatches[index].index + blockMatches[index][0].length
      const blockEnd = index + 1 < blockMatches.length ? blockMatches[index + 1].index : raw.length
      const block = raw.slice(blockStart, blockEnd).replace(/\n+$/, '')
      const sepIndex = block.indexOf('\n---\n')
      if (sepIndex < 0) {
        violations.push(`${name}#${id}: missing --- header separator`)
        continue
      }
      const headerText = block.slice(0, sepIndex)
      const body = block.slice(sepIndex + '\n---\n'.length)
      const headers = new Map()
      for (const line of headerText.split('\n')) {
        const kv = /^([a-z-]+):\s*(.*)$/.exec(line)
        if (!kv) {
          violations.push(`${name}#${id}: malformed header line "${line}"`)
        } else {
          headers.set(kv[1], kv[2].trim())
        }
      }

      const title = headers.get('title') || ''
      if (!title.startsWith(`${id} `) || title.slice(id.length + 1).trim().length === 0) {
        violations.push(`${name}#${id}: title must start with "${id} <summary>"`)
      }
      if (!headers.get('labels')) {
        violations.push(`${name}#${id}: labels header must be non-empty`)
      }
      const refs = (headers.get('blocked-by') || '').split(',').map(item => item.trim()).filter(Boolean)
      if (!headers.has('blocked-by')) {
        violations.push(`${name}#${id}: missing blocked-by header`)
      } else if (headers.get('blocked-by')) {
        if (new Set(refs).size !== refs.length) violations.push(`${name}#${id}: duplicate blocked-by token`)
        for (const ref of refs) {
          if (/^\d{2}$/.test(ref)) {
            if (Number(ref) < 1 || Number(ref) >= index + 1) {
              violations.push(`${name}#${id}: blocked-by "${ref}" must reference an earlier ticket id`)
            }
          } else if (!/^#\d+$/.test(ref)) {
            violations.push(`${name}#${id}: invalid blocked-by token "${ref}"`)
          }
        }
      }

      const parentMatch = /^## Parent\n\n(#\d+)\n/.exec(body)
      if (!parentMatch) {
        violations.push(`${name}#${id}: body must start with ## Parent followed by #<epic>`)
      } else if (expectedParent && parentMatch[1] !== expectedParent) {
        violations.push(`${name}#${id}: ## Parent ${parentMatch[1]} does not match ${companionName} Issue ${expectedParent}`)
      }
      if (!body.includes('\n## What to build\n')) {
        violations.push(`${name}#${id}: missing ## What to build section`)
      }
      if (!body.includes('\n## Acceptance criteria\n')) {
        violations.push(`${name}#${id}: missing ## Acceptance criteria section`)
      }
      if (/(?<![\w/])#[0-2]\d\b/.test(body)) {
        violations.push(`${name}#${id}: body must not contain raw two-digit #00-#29 ticket refs`)
      }

      const hasSnippetException = Boolean(headers.get('snippet-exception'))
      if (!hasSnippetException) {
        if (/```/.test(body)) {
          violations.push(`${name}#${id}: fenced code blocks require a non-empty snippet-exception header`)
        }
        if (/(?:[A-Za-z]:[\\/]|\\\\)/.test(body)) {
          violations.push(`${name}#${id}: body must not contain local drive or UNC paths`)
        }
        if (/\b[\w./-]+\.(?:c?js|mjs|ts|tsx|wxml|wxss|css|json|md|ps1|py)\b/.test(body)) {
          violations.push(`${name}#${id}: body must not name source or doc file paths without snippet-exception`)
        }
      }

      parsedTickets.push({ id, summary: title.slice(id.length + 1).trim(), refs })
    }

    const breakdownHeading = '\n## 拆分记录（仓库副本独有，不在父票正文里）\n'
    const breakdownIndex = companion.indexOf(breakdownHeading)
    if (breakdownIndex >= 0) {
      const breakdown = companion.slice(breakdownIndex + breakdownHeading.length)
      const tableRows = [...breakdown.matchAll(/^\|\s*(\d{2,})\s*\|\s*\[#(\d+)\]\(https:\/\/github\.com\/Baker4real\/minmin-calendar\/issues\/\2\)\s*\|\s*([^|\n]+?)\s*\|[ \t]*([^|\n]*)\|/gm)]
      if (tableRows.length !== parsedTickets.length) {
        violations.push(`${name}: ticket count (${parsedTickets.length}) does not match ${companionName} 拆分记录 rows (${tableRows.length})`)
      } else {
        const issues = new Map(tableRows.map(row => [row[1], `#${row[2]}`]))
        if (new Set(issues.values()).size !== tableRows.length || [...issues.values()].includes(expectedParent)) {
          violations.push(`${name}: each sub-issue must have a distinct number different from the parent`)
        }
        tableRows.forEach((row, idx) => {
          const ticket = parsedTickets[idx]
          if (row[1] !== ticket.id || row[3].trim() !== ticket.summary) {
            violations.push(`${name}#${ticket.id}: "${ticket.summary}" diverges from ${companionName} 拆分记录 row "${row[1]} ${row[3].trim()}"`)
          }
          const expected = ticket.refs.map(ref => ref.startsWith('#') ? ref : issues.get(ref)).sort()
          const actual = breakdownBlockers(row[4].trim(), expected.length)
          if (actual.length !== expected.length || actual.some((ref, i) => ref !== expected[i])) {
            violations.push(`${companionName} row ${ticket.id}: Blocked by should be ${expected.join('、') || '无'}, got ${row[4]}`)
          }
        })
      }
    }
  }

  assert.deepEqual(violations, [])
})

test('CONTEXT.md and PRODUCT.md keep published holiday year bounds aligned with utils/chinaHolidays.js', () => {
  const asciiRange = `${PUBLISHED_HOLIDAY_START_YEAR}-${PUBLISHED_HOLIDAY_END_YEAR}`
  const enDashRange = `${PUBLISHED_HOLIDAY_START_YEAR}–${PUBLISHED_HOLIDAY_END_YEAR}`
  assert.ok(
    read('CONTEXT.md').includes(asciiRange),
    `CONTEXT.md Holiday Data Boundary must state ${asciiRange}`
  )
  assert.ok(
    read('PRODUCT.md').includes(enDashRange) || read('PRODUCT.md').includes(asciiRange),
    `PRODUCT.md Capabilities and Constraints must state ${enDashRange}`
  )
})

test('tracked markdown documents never use local drive-letter or UNC paths as markdown link targets', () => {
  const walkMarkdown = dir => {
    const results = []
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (['.git', 'node_modules', 'cloudfunctions', '.scratch', '.agents', '.claude', '.codex', '.serena', '.zcode', '_external'].includes(entry.name)) continue
        results.push(...walkMarkdown(full))
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        results.push(path.relative(repoRoot, full).replace(/\\/g, '/'))
      }
    }
    return results
  }

  const violations = []
  for (const rel of walkMarkdown(repoRoot)) {
    const lines = read(rel).split('\n')
    lines.forEach((line, idx) => {
      if (/\]\((?:[A-Za-z]:[\\/]|\\\\)/.test(line)) {
        violations.push(`${rel}:${idx + 1}: local drive/UNC markdown link target`)
      }
    })
  }
  assert.deepEqual(violations, [])
})
