const fs = require('node:fs')

const repository = 'Baker4real/minmin-calendar'

function positiveIssueNumber(value) {
  return Number.isSafeInteger(value) && value > 0
}

function checkClosureBatch(parentNumber, targetNumbers, pages, { expectedTotal } = {}) {
  if (!positiveIssueNumber(parentNumber) || !Array.isArray(targetNumbers) || !targetNumbers.length ||
      targetNumbers.some(number => !positiveIssueNumber(number) || number === parentNumber) ||
      new Set(targetNumbers).size !== targetNumbers.length) {
    throw new Error('closure batch requires distinct positive child numbers')
  }
  if (!Array.isArray(pages) || !pages.length || pages.some(page => !Array.isArray(page))) {
    throw new Error('closure batch requires pages of issue records')
  }
  const children = new Map()
  for (const issue of pages.flat()) {
    if (!positiveIssueNumber(issue?.number)) throw new Error('invalid child number')
    if (children.has(issue.number)) throw new Error(`duplicate child #${issue.number}`)
    children.set(issue.number, issue)
  }
  // A partial batch may leave other children open. Parent closure needs an independent count.
  if (expectedTotal !== undefined && (!positiveIssueNumber(expectedTotal) ||
      targetNumbers.length !== expectedTotal || children.size !== expectedTotal)) {
    throw new Error(`child total mismatch: tracker=${expectedTotal}, targets=${targetNumbers.length}, received=${children.size}`)
  }
  for (const number of targetNumbers) {
    const issue = children.get(number)
    if (!issue) throw new Error(`missing child #${number}`)
    if (issue.html_url !== `https://github.com/${repository}/issues/${number}` ||
        issue.parent_issue_url !== `https://api.github.com/repos/${repository}/issues/${parentNumber}`) {
      throw new Error(`wrong repository or parent for #${number}`)
    }
    if (issue.state !== 'closed' || issue.state_reason !== 'completed') {
      throw new Error(`#${number} is not closed as completed`)
    }
  }
  return { parent: parentNumber, verified: targetNumbers, outsideBatch: children.size - targetNumbers.length }
}

// Consume the REST sub_issues pages produced by gh api --paginate --slurp.
if (require.main === module) {
  try {
    const [parent, targets, ...extra] = process.argv.slice(2)
    if (!/^[1-9]\d*$/.test(parent) || !/^[1-9]\d*(,[1-9]\d*)*$/.test(targets) ||
        (extra.length && (extra.length !== 2 || extra[0] !== '--expect-total' || !/^[1-9]\d*$/.test(extra[1])))) {
      throw new Error('usage: node tests/tools/checkClosureBatch.cjs <parent> <comma-separated child numbers> [--expect-total N]')
    }
    const pages = JSON.parse(fs.readFileSync(0, 'utf8').replace(/^\uFEFF/, ''))
    const options = extra.length ? { expectedTotal: Number(extra[1]) } : {}
    console.log(JSON.stringify(checkClosureBatch(Number(parent), targets.split(',').map(Number), pages, options)))
  } catch (error) {
    console.error(error instanceof SyntaxError ? 'expected JSON pages from gh api' : error.message)
    process.exitCode = 1
  }
}

module.exports = { checkClosureBatch }
