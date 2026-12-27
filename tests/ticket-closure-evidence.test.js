const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const test = require('node:test')

const tool = path.join(__dirname, 'tools', 'ticketClosureEvidence.cjs')
const commit = 'a'.repeat(40)

function fixture(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ticket-closure-evidence-'))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const root = path.join(base, 'repo')
  const comments = path.join(base, 'comments')
  fs.mkdirSync(root, { recursive: true })
  fs.mkdirSync(comments, { recursive: true })
  return { base, root, comments }
}

function write(root, relative, contents) {
  const file = path.join(root, relative)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, contents)
  return file
}

function blob(relative, line, atCommit = commit) {
  return `https://github.com/Baker4real/minmin-calendar/blob/${atCommit}/${relative}#L${line}`
}

function raw(relative, atCommit = commit) {
  return `https://raw.githubusercontent.com/Baker4real/minmin-calendar/${atCommit}/${relative}`
}

function run(root, files, extra = []) {
  const result = spawnSync(process.execPath, [tool, '--root', root, '--commit', commit, '--files', files.join(','), ...extra], {
    encoding: 'utf8',
    windowsHide: true
  })
  let report
  try {
    report = JSON.parse(result.stdout)
  } catch (error) {
    assert.fail(`CLI did not emit JSON: ${error.message}\nstdout: ${result.stdout}\nstderr: ${result.stderr}`)
  }
  return { status: result.status, report, stderr: result.stderr }
}

test('accepts exact static test titles and images across multiple Markdown files', t => {
  const { root, comments } = fixture(t)
  write(root, 'tests/example.test.js', [
    "const test = require('node:test')",
    '',
    "test('single quoted title', () => {})",
    'test("double quoted title", () => {})',
    'test(`template title`, () => {})',
    ''
  ].join('\n'))
  write(root, 'docs/evidence/one.png', Buffer.from([0x89, 0x50, 0x4e, 0x47]))
  write(root, 'images/two.png', Buffer.from([0x89, 0x50, 0x4e, 0x47]))
  const first = write(comments, 'first.md', [
    `\`single quoted title\` [source](${blob('tests/example.test.js', 3)})`,
    `\`double quoted title\`: ${blob('tests/example.test.js', 4)}`,
    `[current 图](${raw('docs/evidence/one.png')})`,
    ''
  ].join('\n'))
  const second = write(comments, 'second.md', [
    `\`template title\` ${blob('tests/example.test.js', 5)}`,
    `\`template title\` ${blob('tests/example.test.js', 5)}`,
    `[current 图](${raw('images/two.png')})`,
    ''
  ].join('\n'))

  const { status, report } = run(root, [first, second], ['--expect-current-images', '2'])
  assert.equal(status, 0)
  assert.deepEqual(report.failures, [])
  assert.deepEqual(report.counts, { checkedFiles: 2, namedTests: 3, images: 2, currentLinks: 2 })
  assert.equal(report.commit, commit)
})

test('continues past dynamic template literals before real test declarations', t => {
  const { root, comments } = fixture(t)
  write(root, 'tests/example.test.js', [
    'const dynamic = `expected ${selector}`',
    'const nested = `prefix ${value ? `inner ${other}` : ""} suffix`',
    'const multiline = `first ${value}',
    'second ${other}`',
    "test('after dynamic templates', () => {})",
    ''
  ].join('\n'))
  const comment = write(comments, 'dynamic.md', `\`after dynamic templates\` ${blob('tests/example.test.js', 5)}\n`)

  const { status, report } = run(root, [comment])
  assert.equal(status, 0)
  assert.equal(report.namedTests, 1)
  assert.deepEqual(report.failures, [])
})

test('does not reuse a test name across an earlier link on the same line', t => {
  const { root, comments } = fixture(t)
  write(root, 'tests/example.test.js', [
    "test('first title', () => {})",
    "test('second title', () => {})",
    ''
  ].join('\n'))
  const comment = write(comments, 'multiple-links.md', [
    `\`first title\` [source](${blob('tests/example.test.js', 1)}); [同文件:2](${blob('tests/example.test.js', 2)})`,
    `\`second title\` [source](${blob('tests/example.test.js', 2)})`,
    ''
  ].join('\n'))

  const { status, report } = run(root, [comment])
  assert.equal(status, 0)
  assert.equal(report.namedTests, 2)
  assert.deepEqual(report.failures, [])
})

test('rejects a renamed test even when its source file still exists', t => {
  const { root, comments } = fixture(t)
  write(root, 'tests/example.test.js', "test('new title', () => {})\n")
  const comment = write(comments, 'renamed.md', `\`old title\` ${blob('tests/example.test.js', 1)}\n`)

  const { status, report } = run(root, [comment])
  assert.equal(status, 1)
  assert.equal(report.namedTests, 1)
  assert.deepEqual(report.failures.map(failure => failure.type), ['named-test-missing'])
  assert.equal(report.failures[0].test, 'old title')
  assert.equal(report.failures[0].expectedLine, 1)
  assert.equal(report.counts, undefined)
})

test('reports actualLine when an exact test title moved', t => {
  const { root, comments } = fixture(t)
  write(root, 'tests/example.test.js', [
    "const test = require('node:test')",
    '',
    "test('stable title', () => {})",
    ''
  ].join('\n'))
  const comment = write(comments, 'moved.md', `\`stable title\` ${blob('tests/example.test.js', 1)}\n`)

  const { status, report } = run(root, [comment])
  assert.equal(status, 1)
  assert.equal(report.failures.length, 1)
  assert.equal(report.failures[0].type, 'named-test-line')
  assert.equal(report.failures[0].expectedLine, 1)
  assert.equal(report.failures[0].actualLine, 3)
})

test('rejects test and image evidence pinned to another commit', t => {
  const { root, comments } = fixture(t)
  const otherCommit = 'b'.repeat(40)
  write(root, 'tests/example.test.js', "test('stable title', () => {})\n")
  write(root, 'docs/evidence/one.png', Buffer.from([0x89, 0x50, 0x4e, 0x47]))
  const comment = write(comments, 'wrong-commit.md', [
    `\`stable title\` ${blob('tests/example.test.js', 1, otherCommit)}`,
    `[current 图](${raw('docs/evidence/one.png', otherCommit)})`,
    ''
  ].join('\n'))

  const { status, report } = run(root, [comment], ['--expect-current-images', '1'])
  assert.equal(status, 1)
  assert.deepEqual(report.failures.map(failure => failure.type), ['test-commit', 'image-commit'])
  assert.deepEqual(report.failures.map(failure => failure.actualCommit), [otherCommit, otherCommit])
})

test('rejects missing images and traversal even when the traversal target exists', t => {
  const { root, comments } = fixture(t)
  write(root, 'docs/secret.png', Buffer.from([0x89, 0x50, 0x4e, 0x47]))
  const comment = write(comments, 'bad-images.md', [
    `[missing](${raw('docs/evidence/missing.png')})`,
    `[traversal](${raw('docs/evidence/../secret.png')})`,
    ''
  ].join('\n'))

  const { status, report } = run(root, [comment])
  assert.equal(status, 1)
  assert.equal(report.images, 2)
  assert.equal(report.failures.length, 2)
  assert.deepEqual(report.failures.map(failure => failure.type), ['image', 'image'])
  assert.match(report.failures[0].message, /ENOENT|no such file/i)
  assert.match(report.failures[1].message, /unsafe path|stay under|escapes/i)
})

test('does not mistake SHA or tests-path code spans for test names', t => {
  const { root, comments } = fixture(t)
  const sha256 = 'b'.repeat(64)
  const comment = write(comments, 'non-tests.md', [
    `\`${commit}\` ${blob('tests/example.test.js', 1)}`,
    `\`${sha256}\` [验证日志](${blob('docs/verification-log.md', 10)})`,
    `\`tests/example.test.js\` ${blob('tests/example.test.js', 1)}`,
    ''
  ].join('\n'))

  const { status, report } = run(root, [comment])
  assert.equal(status, 0)
  assert.equal(report.namedTests, 0)
  assert.deepEqual(report.failures, [])

  const bad = write(comments, 'bad-doc-test.md', `\`real test title\` [验证日志](${blob('docs/verification-log.md', 10)})\n`)
  const rejected = run(root, [bad])
  assert.equal(rejected.status, 1)
  assert.equal(rejected.report.failures[0].type, 'test-path')

  const branchAndDoc = write(comments, 'branch-and-doc.md', [
    `本地临时分支 \`feat/happy-time-347\` 已删除；详见验证日志 [docs/verification-log.md:360](${blob('docs/verification-log.md', 360)})`,
    `已完成收口；详见 \`some-note\`；验证日志 [docs/verification-log.md:10](${blob('docs/verification-log.md', 10)})`,
    ''
  ].join('\n'))
  const allowed = run(root, [branchAndDoc])
  assert.equal(allowed.status, 0)
  assert.equal(allowed.report.namedTests, 0)
  assert.deepEqual(allowed.report.failures, [])
})

test('rejects a current-image count mismatch without deduplicating markers', t => {
  const { root, comments } = fixture(t)
  write(root, 'images/two.png', Buffer.from([0x89, 0x50, 0x4e, 0x47]))
  const comment = write(comments, 'current-count.md', [
    `[current 图](${raw('images/two.png')})`,
    `[current 图](${raw('images/two.png')})`,
    ''
  ].join('\n'))

  const { status, report } = run(root, [comment], ['--expect-current-images', '1'])
  assert.equal(status, 1)
  assert.equal(report.currentLinks, 2)
  assert.equal(report.images, 1)
  assert.deepEqual(report.failures, [{ type: 'current-image-count', expected: 1, actual: 2 }])
})

test('returns exit 2 for missing, malformed and unknown arguments', t => {
  const { root, comments } = fixture(t)
  const comment = write(comments, 'comment.md', '')
  const cases = [
    [],
    ['--root', root, '--commit', 'not-a-sha', '--files', comment],
    ['--root', root, '--commit', commit, '--files', comment, '--unknown'],
    ['--root', root, '--commit', commit, '--files', comment, '--expect-current-images', '-1']
  ]
  for (const args of cases) {
    const result = spawnSync(process.execPath, [tool, ...args], { encoding: 'utf8', windowsHide: true })
    assert.equal(result.status, 2, `args: ${args.join(' ')}\n${result.stderr}`)
    const report = JSON.parse(result.stdout)
    assert.equal(typeof report.error, 'string')
    assert.match(report.usage, /^node tests\/tools\/ticketClosureEvidence\.cjs /)
  }
})

test('fails closed for non-UTF8 Markdown and test sources', t => {
  const { root, comments } = fixture(t)
  const invalidMarkdown = write(comments, 'invalid.md', Buffer.from([0xff]))
  const markdownResult = run(root, [invalidMarkdown])
  assert.equal(markdownResult.status, 1)
  assert.equal(markdownResult.report.failures[0].type, 'markdown-read')
  assert.equal(markdownResult.report.counts, undefined)

  write(root, 'tests/example.test.js', Buffer.from([0xff]))
  const comment = write(comments, 'invalid-source.md', `\`title\` ${blob('tests/example.test.js', 1)}\n`)
  const sourceResult = run(root, [comment])
  assert.equal(sourceResult.status, 1)
  assert.equal(sourceResult.report.failures[0].type, 'test-source-read')
  assert.equal(sourceResult.report.counts, undefined)
})

test('fails closed when the repository root is unavailable', t => {
  const { base, comments } = fixture(t)
  const comment = write(comments, 'empty.md', '')
  const { status, report } = run(path.join(base, 'missing-repo'), [comment])
  assert.equal(status, 1)
  assert.equal(report.checkedFiles, 1)
  assert.equal(report.failures[0].type, 'root-read')
  assert.equal(report.counts, undefined)
})
