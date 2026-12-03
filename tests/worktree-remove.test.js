const assert = require('node:assert/strict')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const test = require('node:test')

const ROOT = process.platform === 'win32' ? 'D:/agents/projects' : '/tmp/minmin-worktree-tests'
const MAIN = `${ROOT}/敏敏子日历`
const TARGET = `${ROOT}/敏敏子日历-retro`
const DEVTOOLS_CLI = 'D:/Program Files (x86)/Tencent/微信web开发者工具/cli.bat'

function porcelain(...worktrees) {
  return worktrees.map(worktree => `worktree ${worktree}\nHEAD 0123456789012345678901234567890123456789\ndetached\n`).join('\n')
}

function ok(stdout = '') {
  return { status: 0, stdout, stderr: '' }
}

test('removes a registered clean worktree only after confirming unregistration and disk disappearance', async () => {
  const { removeWorktree } = await import('./tools/worktreeRemove.mjs')
  const calls = []
  const lists = [porcelain(MAIN, TARGET), porcelain(MAIN)]
  const directoryStates = [true, false]
  const runner = (command, args) => {
    calls.push({ command, args })
    if (command === 'git' && args.join(' ') === 'worktree list --porcelain') return ok(lists.shift())
    if (command === 'git' && args.join(' ') === `-C ${path.resolve(TARGET)} status --porcelain`) return ok('')
    if (command === 'git' && args.join(' ') === `worktree remove ${path.resolve(TARGET)}`) return ok('')
    throw new Error(`Unexpected command: ${command} ${args.join(' ')}`)
  }
  const fs = { existsSync: () => directoryStates.shift() }

  const result = removeWorktree({ targetPath: TARGET, runner, fs })

  assert.equal(result.status, 'removed')
  assert.equal(result.path, path.resolve(TARGET))
  assert.equal(result.attempts, 1)
  assert.equal(result.remaining, false)
  assert.match(result.message, /removed/i)
  assert.deepEqual(calls.map(call => [call.command, ...call.args]), [
    ['git', 'worktree', 'list', '--porcelain'],
    ['git', '-C', path.resolve(TARGET), 'status', '--porcelain'],
    ['git', 'worktree', 'remove', path.resolve(TARGET)],
    ['git', 'worktree', 'list', '--porcelain']
  ])
  assert.equal(directoryStates.length, 0)
})

test('rejects a relative path before running git or touching the filesystem', async () => {
  const { removeWorktree } = await import('./tools/worktreeRemove.mjs')
  const runner = () => { throw new Error('runner must not be called') }
  const fs = { existsSync: () => { throw new Error('filesystem must not be read') } }

  const result = removeWorktree({ targetPath: 'relative/worktree', runner, fs })

  assert.deepEqual(result, {
    status: 'invalid-arguments',
    path: 'relative/worktree',
    attempts: 0,
    remaining: null,
    message: 'Target path must be absolute: relative/worktree'
  })
})

test('refuses the main checkout after reading registration and before any removal', async () => {
  const { removeWorktree } = await import('./tools/worktreeRemove.mjs')
  const calls = []
  const runner = (command, args) => {
    calls.push([command, ...args])
    return ok(porcelain(MAIN, TARGET))
  }
  const fs = { existsSync: () => { throw new Error('main checkout must be rejected before disk checks') } }

  const result = removeWorktree({ targetPath: MAIN, runner, fs })

  assert.equal(result.status, 'safety-refused')
  assert.equal(result.path, path.resolve(MAIN))
  assert.equal(result.attempts, 0)
  assert.equal(result.remaining, true)
  assert.match(result.message, /main checkout/i)
  assert.deepEqual(calls, [['git', 'worktree', 'list', '--porcelain']])
})

test('refuses an unregistered target without accepting a same-named directory', async () => {
  const { removeWorktree } = await import('./tools/worktreeRemove.mjs')
  const calls = []
  const runner = (command, args) => {
    calls.push([command, ...args])
    return ok(porcelain(MAIN, `${TARGET}-other`))
  }
  const fs = { existsSync: () => { throw new Error('unregistered target must be rejected before disk checks') } }

  const result = removeWorktree({ targetPath: TARGET, runner, fs })

  assert.equal(result.status, 'safety-refused')
  assert.equal(result.path, path.resolve(TARGET))
  assert.equal(result.attempts, 0)
  assert.equal(result.remaining, null)
  assert.match(result.message, /not a registered worktree/i)
  assert.deepEqual(calls, [['git', 'worktree', 'list', '--porcelain']])
})

test('refuses a dirty registered worktree before attempting removal', async () => {
  const { removeWorktree } = await import('./tools/worktreeRemove.mjs')
  const calls = []
  const runner = (command, args) => {
    calls.push([command, ...args])
    if (args.join(' ') === 'worktree list --porcelain') return ok(porcelain(MAIN, TARGET))
    if (args.join(' ') === `-C ${path.resolve(TARGET)} status --porcelain`) return ok(' M app.js\n?? scratch.txt\n')
    throw new Error('dirty worktree must not be removed')
  }

  const result = removeWorktree({ targetPath: TARGET, runner, fs: { existsSync: () => true } })

  assert.equal(result.status, 'safety-refused')
  assert.equal(result.path, path.resolve(TARGET))
  assert.equal(result.attempts, 0)
  assert.equal(result.remaining, true)
  assert.match(result.message, /dirty/i)
  assert.deepEqual(calls, [
    ['git', 'worktree', 'list', '--porcelain'],
    ['git', '-C', path.resolve(TARGET), 'status', '--porcelain']
  ])
})

test('reports devtools-lock without quitting the IDE when Permission denied and no flag is set', async () => {
  const { removeWorktree } = await import('./tools/worktreeRemove.mjs')
  const calls = []
  const lists = [porcelain(MAIN, TARGET), porcelain(MAIN, TARGET)]
  const directoryStates = [true, true]
  const runner = (command, args) => {
    calls.push([command, ...args])
    if (args.join(' ') === 'worktree list --porcelain') return ok(lists.shift())
    if (args.join(' ') === `-C ${path.resolve(TARGET)} status --porcelain`) return ok('')
    if (args.join(' ') === `worktree remove ${path.resolve(TARGET)}`) return { status: 1, stdout: '', stderr: 'fatal: Permission denied' }
    throw new Error(`Unexpected command: ${command} ${args.join(' ')}`)
  }

  const result = removeWorktree({
    targetPath: TARGET,
    runner,
    fs: { existsSync: () => directoryStates.shift() }
  })

  assert.equal(result.status, 'devtools-lock')
  assert.equal(result.path, path.resolve(TARGET))
  assert.equal(result.attempts, 1)
  assert.equal(result.remaining, true)
  assert.match(result.message, /DevTools lock/i)
  assert.equal(calls.some(call => call[0] !== 'git'), false)
  assert.deepEqual(calls, [
    ['git', 'worktree', 'list', '--porcelain'],
    ['git', '-C', path.resolve(TARGET), 'status', '--porcelain'],
    ['git', 'worktree', 'remove', path.resolve(TARGET)],
    ['git', 'worktree', 'list', '--porcelain']
  ])
})

test('explicit lock flag calls official DevTools quit once and retries removal once', async () => {
  const { removeWorktree } = await import('./tools/worktreeRemove.mjs')
  const calls = []
  const lists = [porcelain(MAIN, TARGET), porcelain(MAIN, TARGET), porcelain(MAIN)]
  const directoryStates = [true, true, false]
  const removals = [
    { status: 1, stdout: '', stderr: 'fatal: Permission denied' },
    ok('')
  ]
  const runner = (command, args) => {
    calls.push([command, ...args])
    if (command === DEVTOOLS_CLI && args.join(' ') === 'quit') return ok('')
    if (command === 'git' && args.join(' ') === 'worktree list --porcelain') return ok(lists.shift())
    if (command === 'git' && args.join(' ') === `-C ${path.resolve(TARGET)} status --porcelain`) return ok('')
    if (command === 'git' && args.join(' ') === `worktree remove ${path.resolve(TARGET)}`) return removals.shift()
    throw new Error(`Unexpected command: ${command} ${args.join(' ')}`)
  }

  const result = removeWorktree({
    targetPath: TARGET,
    quitDevToolsOnLock: true,
    runner,
    fs: { existsSync: () => directoryStates.shift() }
  })

  assert.equal(result.status, 'removed')
  assert.equal(result.path, path.resolve(TARGET))
  assert.equal(result.attempts, 2)
  assert.equal(result.remaining, false)
  assert.equal(calls.filter(call => call[0] === DEVTOOLS_CLI).length, 1)
  assert.equal(calls.filter(call => call[0] === 'git' && call[1] === 'worktree' && call[2] === 'remove').length, 2)
  assert.deepEqual(calls, [
    ['git', 'worktree', 'list', '--porcelain'],
    ['git', '-C', path.resolve(TARGET), 'status', '--porcelain'],
    ['git', 'worktree', 'remove', path.resolve(TARGET)],
    ['git', 'worktree', 'list', '--porcelain'],
    [DEVTOOLS_CLI, 'quit'],
    ['git', 'worktree', 'remove', path.resolve(TARGET)],
    ['git', 'worktree', 'list', '--porcelain']
  ])
  assert.equal(calls.flat().includes('--force'), false)
  assert.equal(calls.flat().includes('-f'), false)
})

test('quit failure stops before retry and reports remove-failed for the same target', async () => {
  const { removeWorktree } = await import('./tools/worktreeRemove.mjs')
  const calls = []
  const lists = [porcelain(MAIN, TARGET), porcelain(MAIN, TARGET)]
  const runner = (command, args) => {
    calls.push([command, ...args])
    if (command === DEVTOOLS_CLI && args.join(' ') === 'quit') return { status: 1, stdout: '', stderr: 'IDE quit failed' }
    if (command === 'git' && args.join(' ') === 'worktree list --porcelain') return ok(lists.shift())
    if (command === 'git' && args.join(' ') === `-C ${path.resolve(TARGET)} status --porcelain`) return ok('')
    if (command === 'git' && args.join(' ') === `worktree remove ${path.resolve(TARGET)}`) return { status: 1, stdout: '', stderr: 'fatal: Permission denied' }
    throw new Error(`Unexpected command: ${command} ${args.join(' ')}`)
  }

  const result = removeWorktree({
    targetPath: TARGET,
    quitDevToolsOnLock: true,
    runner,
    fs: { existsSync: () => true }
  })

  assert.equal(result.status, 'remove-failed')
  assert.equal(result.path, path.resolve(TARGET))
  assert.equal(result.attempts, 1)
  assert.equal(result.remaining, true)
  assert.match(result.message, /quit failed/i)
  assert.ok(result.message.includes(path.resolve(TARGET)))
  assert.equal(calls.filter(call => call[0] === DEVTOOLS_CLI).length, 1)
  assert.equal(calls.filter(call => call[0] === 'git' && call[1] === 'worktree' && call[2] === 'remove').length, 1)
})

test('reports orphaned-directory without quitting or recursive deletion when unregistered but the path remains', async () => {
  const { removeWorktree } = await import('./tools/worktreeRemove.mjs')
  const calls = []
  const lists = [porcelain(MAIN, TARGET), porcelain(MAIN)]
  const directoryStates = [true, true]
  const runner = (command, args) => {
    calls.push([command, ...args])
    if (command === 'git' && args.join(' ') === 'worktree list --porcelain') return ok(lists.shift())
    if (command === 'git' && args.join(' ') === `-C ${path.resolve(TARGET)} status --porcelain`) return ok('')
    if (command === 'git' && args.join(' ') === `worktree remove ${path.resolve(TARGET)}`) return { status: 1, stdout: '', stderr: 'fatal: Permission denied' }
    throw new Error(`Unexpected command: ${command} ${args.join(' ')}`)
  }
  const fs = {
    existsSync: () => directoryStates.shift(),
    rmSync: () => { throw new Error('recursive deletion is forbidden') }
  }

  const result = removeWorktree({ targetPath: TARGET, quitDevToolsOnLock: true, runner, fs })

  assert.deepEqual(result, {
    status: 'orphaned-directory',
    path: path.resolve(TARGET),
    attempts: 1,
    remaining: true,
    message: `Worktree unregistered but directory remains: ${path.resolve(TARGET)}`
  })
  assert.equal(calls.some(call => call[0] === DEVTOOLS_CLI), false)
  assert.deepEqual(calls, [
    ['git', 'worktree', 'list', '--porcelain'],
    ['git', '-C', path.resolve(TARGET), 'status', '--porcelain'],
    ['git', 'worktree', 'remove', path.resolve(TARGET)],
    ['git', 'worktree', 'list', '--porcelain']
  ])
})

test('keeps a later non-permission failure target-local without retry or prior-success leakage', async () => {
  const { removeWorktree } = await import('./tools/worktreeRemove.mjs')
  const first = `${ROOT}/retro-first`
  const second = `${ROOT}/retro-second`
  const calls = []
  const lists = [
    porcelain(MAIN, first, second),
    porcelain(MAIN, second),
    porcelain(MAIN, second),
    porcelain(MAIN, second)
  ]
  const directoryStates = [true, false, true, true]
  const runner = (command, args) => {
    calls.push([command, ...args])
    if (command === 'git' && args.join(' ') === 'worktree list --porcelain') return ok(lists.shift())
    if (command === 'git' && args[0] === '-C' && args.slice(2).join(' ') === 'status --porcelain') return ok('')
    if (command === 'git' && args.join(' ') === `worktree remove ${path.resolve(first)}`) return ok('')
    if (command === 'git' && args.join(' ') === `worktree remove ${path.resolve(second)}`) {
      return { status: 1, stdout: '', stderr: `fatal: not a worktree: ${'x'.repeat(600)}` }
    }
    throw new Error(`Unexpected command: ${command} ${args.join(' ')}`)
  }
  const fs = { existsSync: () => directoryStates.shift() }

  const firstResult = removeWorktree({ targetPath: first, runner, fs })
  const secondResult = removeWorktree({ targetPath: second, runner, fs })

  assert.equal(firstResult.status, 'removed')
  assert.equal(firstResult.attempts, 1)
  assert.equal(secondResult.status, 'remove-failed')
  assert.equal(secondResult.path, path.resolve(second))
  assert.equal(secondResult.attempts, 1)
  assert.equal(secondResult.remaining, true)
  assert.ok(secondResult.message.includes(path.resolve(second)))
  assert.equal(secondResult.message.includes(first), false)
  assert.equal(secondResult.message.includes('Removed worktree'), false)
  assert.ok(secondResult.message.length <= 500)
  assert.equal(calls.filter(call => call[0] === 'git' && call[1] === 'worktree' && call[2] === 'remove' && call[3] === path.resolve(second)).length, 1)
  assert.equal(calls.some(call => call[0] === DEVTOOLS_CLI), false)
})

test('converts a remove command exception into remove-failed after rereading registration and disk', async () => {
  const { removeWorktree } = await import('./tools/worktreeRemove.mjs')
  const calls = []
  const lists = [porcelain(MAIN, TARGET), porcelain(MAIN, TARGET)]
  const directoryStates = [true, true]
  const runner = (command, args) => {
    calls.push([command, ...args])
    if (command === 'git' && args.join(' ') === 'worktree list --porcelain') return ok(lists.shift())
    if (command === 'git' && args.join(' ') === `-C ${path.resolve(TARGET)} status --porcelain`) return ok('')
    if (command === 'git' && args.join(' ') === `worktree remove ${path.resolve(TARGET)}`) throw new Error('spawnSync git failed')
    throw new Error(`Unexpected command: ${command} ${args.join(' ')}`)
  }

  const result = removeWorktree({ targetPath: TARGET, runner, fs: { existsSync: () => directoryStates.shift() } })

  assert.equal(result.status, 'remove-failed')
  assert.equal(result.path, path.resolve(TARGET))
  assert.equal(result.attempts, 1)
  assert.equal(result.remaining, true)
  assert.match(result.message, /spawnSync git failed/)
  assert.deepEqual(calls, [
    ['git', 'worktree', 'list', '--porcelain'],
    ['git', '-C', path.resolve(TARGET), 'status', '--porcelain'],
    ['git', 'worktree', 'remove', path.resolve(TARGET)],
    ['git', 'worktree', 'list', '--porcelain']
  ])
})

test('classifies an orphan after the sole retry when the first Permission denied was a thrown command error', async () => {
  const { removeWorktree } = await import('./tools/worktreeRemove.mjs')
  const calls = []
  const lists = [porcelain(MAIN, TARGET), porcelain(MAIN, TARGET), porcelain(MAIN)]
  const directoryStates = [true, true, true]
  let removals = 0
  const runner = (command, args) => {
    calls.push([command, ...args])
    if (command === DEVTOOLS_CLI && args.join(' ') === 'quit') return ok('')
    if (command === 'git' && args.join(' ') === 'worktree list --porcelain') return ok(lists.shift())
    if (command === 'git' && args.join(' ') === `-C ${path.resolve(TARGET)} status --porcelain`) return ok('')
    if (command === 'git' && args.join(' ') === `worktree remove ${path.resolve(TARGET)}`) {
      removals += 1
      if (removals === 1) throw new Error('Permission denied')
      return { status: 1, stdout: '', stderr: 'remove failed after unregister' }
    }
    throw new Error(`Unexpected command: ${command} ${args.join(' ')}`)
  }

  const result = removeWorktree({
    targetPath: TARGET,
    quitDevToolsOnLock: true,
    runner,
    fs: { existsSync: () => directoryStates.shift() }
  })

  assert.deepEqual(result, {
    status: 'orphaned-directory',
    path: path.resolve(TARGET),
    attempts: 2,
    remaining: true,
    message: `Worktree unregistered but directory remains: ${path.resolve(TARGET)}`
  })
  assert.equal(removals, 2)
  assert.equal(calls.filter(call => call[0] === DEVTOOLS_CLI).length, 1)
})

test('reports registration and dirty-inspection command failures as runtime failures without removal', async () => {
  const { removeWorktree } = await import('./tools/worktreeRemove.mjs')
  for (const failure of ['list', 'status']) {
    const calls = []
    const runner = (command, args) => {
      calls.push([command, ...args])
      if (args.join(' ') === 'worktree list --porcelain') {
        return failure === 'list'
          ? { status: 128, stdout: '', stderr: 'git worktree list exploded' }
          : ok(porcelain(MAIN, TARGET))
      }
      if (args.join(' ') === `-C ${path.resolve(TARGET)} status --porcelain`) {
        return { status: 128, stdout: '', stderr: 'git status exploded' }
      }
      throw new Error('inspection failure must not reach removal')
    }

    const result = removeWorktree({ targetPath: TARGET, runner, fs: { existsSync: () => true } })

    assert.equal(result.status, 'remove-failed', failure)
    assert.equal(result.path, path.resolve(TARGET), failure)
    assert.equal(result.attempts, 0, failure)
    assert.equal(result.remaining, failure === 'list' ? null : true, failure)
    assert.match(result.message, failure === 'list' ? /list worktrees/i : /inspect.*status/i)
    assert.equal(calls.some(call => call[1] === 'worktree' && call[2] === 'remove'), false, failure)
    assert.equal(calls.length, failure === 'list' ? 1 : 2, failure)
  }
})

test('does not misclassify a failed post-remove registration read as an orphan or retry blindly', async () => {
  const { removeWorktree } = await import('./tools/worktreeRemove.mjs')
  const calls = []
  let lists = 0
  const runner = (command, args) => {
    calls.push([command, ...args])
    if (command === 'git' && args.join(' ') === 'worktree list --porcelain') {
      lists += 1
      return lists === 1 ? ok(porcelain(MAIN, TARGET)) : { status: 128, stdout: '', stderr: 'post-remove list failed' }
    }
    if (command === 'git' && args.join(' ') === `-C ${path.resolve(TARGET)} status --porcelain`) return ok('')
    if (command === 'git' && args.join(' ') === `worktree remove ${path.resolve(TARGET)}`) return { status: 1, stdout: '', stderr: 'Permission denied' }
    throw new Error(`Unexpected command: ${command} ${args.join(' ')}`)
  }

  const result = removeWorktree({ targetPath: TARGET, quitDevToolsOnLock: true, runner, fs: { existsSync: () => true } })

  assert.equal(result.status, 'remove-failed')
  assert.equal(result.path, path.resolve(TARGET))
  assert.equal(result.attempts, 1)
  assert.equal(result.remaining, true)
  assert.match(result.message, /verify registration/i)
  assert.equal(calls.some(call => call[0] === DEVTOOLS_CLI), false)
  assert.equal(calls.filter(call => call[0] === 'git' && call[1] === 'worktree' && call[2] === 'remove').length, 1)
})

test('CLI emits bounded five-field JSON and uses exit 2 for argument rejection without running git', () => {
  const cli = path.join(__dirname, 'tools', 'worktreeRemove.mjs')
  const completed = spawnSync(process.execPath, [cli, '--path', 'relative/worktree'], { encoding: 'utf8' })

  assert.equal(completed.status, 2)
  assert.equal(completed.stderr, '')
  const lines = completed.stdout.trim().split(/\r?\n/)
  assert.equal(lines.length, 1)
  const report = JSON.parse(lines[0])
  assert.deepEqual(Object.keys(report), ['status', 'path', 'attempts', 'remaining', 'message'])
  assert.deepEqual(report, {
    status: 'invalid-arguments',
    path: 'relative/worktree',
    attempts: 0,
    remaining: null,
    message: 'Target path must be absolute: relative/worktree'
  })
  assert.ok(completed.stdout.length < 1000)
})

test('refuses a registered target whose directory is missing before status or removal', async () => {
  const { removeWorktree } = await import('./tools/worktreeRemove.mjs')
  const calls = []
  const runner = (command, args) => {
    calls.push([command, ...args])
    return ok(porcelain(MAIN, TARGET))
  }

  const result = removeWorktree({ targetPath: TARGET, runner, fs: { existsSync: () => false } })

  assert.deepEqual(result, {
    status: 'safety-refused',
    path: path.resolve(TARGET),
    attempts: 0,
    remaining: false,
    message: `Target directory does not exist: ${path.resolve(TARGET)}`
  })
  assert.deepEqual(calls, [['git', 'worktree', 'list', '--porcelain']])
})

test('returns remove-failed with attempts 2 and no extra quit when the sole retry still fails', async () => {
  const { removeWorktree } = await import('./tools/worktreeRemove.mjs')
  const calls = []
  const lists = [porcelain(MAIN, TARGET), porcelain(MAIN, TARGET), porcelain(MAIN, TARGET)]
  const runner = (command, args) => {
    calls.push([command, ...args])
    if (command === DEVTOOLS_CLI && args.join(' ') === 'quit') return ok('')
    if (command === 'git' && args.join(' ') === 'worktree list --porcelain') return ok(lists.shift())
    if (command === 'git' && args.join(' ') === `-C ${path.resolve(TARGET)} status --porcelain`) return ok('')
    if (command === 'git' && args.join(' ') === `worktree remove ${path.resolve(TARGET)}`) return { status: 1, stdout: '', stderr: 'Permission denied' }
    throw new Error(`Unexpected command: ${command} ${args.join(' ')}`)
  }

  const result = removeWorktree({ targetPath: TARGET, quitDevToolsOnLock: true, runner, fs: { existsSync: () => true } })

  assert.equal(result.status, 'remove-failed')
  assert.equal(result.path, path.resolve(TARGET))
  assert.equal(result.attempts, 2)
  assert.equal(result.remaining, true)
  assert.ok(result.message.includes(path.resolve(TARGET)))
  assert.equal(calls.filter(call => call[0] === DEVTOOLS_CLI).length, 1)
  assert.equal(calls.filter(call => call[0] === 'git' && call[1] === 'worktree' && call[2] === 'remove').length, 2)
})

test('bounds invalid-argument JSON even when the supplied path is extremely long', async () => {
  const { removeWorktree } = await import('./tools/worktreeRemove.mjs')
  const targetPath = 'x'.repeat(5000)
  const result = removeWorktree({
    targetPath,
    runner: () => { throw new Error('runner must not be called') },
    fs: { existsSync: () => { throw new Error('filesystem must not be read') } }
  })

  assert.equal(result.status, 'invalid-arguments')
  assert.equal(result.attempts, 0)
  assert.equal(result.remaining, null)
  assert.ok(result.path.length <= 512)
  assert.ok(result.message.length <= 500)
  assert.ok(JSON.stringify(result).length <= 1200)
})

test('CLI classifies an unexpected execution exception as runtime failure instead of invalid arguments', async () => {
  const { runCli } = await import('./tools/worktreeRemove.mjs')
  const output = []
  const runner = () => ok(porcelain(MAIN, TARGET))
  const fs = { existsSync: () => { throw new Error('disk read failed') } }

  const exitCode = runCli(['--path', TARGET], { runner, fs, write: line => output.push(line) })

  assert.equal(exitCode, 1)
  assert.equal(output.length, 1)
  const report = JSON.parse(output[0])
  assert.deepEqual(Object.keys(report), ['status', 'path', 'attempts', 'remaining', 'message'])
  assert.equal(report.status, 'remove-failed')
  assert.equal(report.path, path.resolve(TARGET))
  assert.equal(report.attempts, 0)
  assert.equal(report.remaining, null)
  assert.match(report.message, /disk read failed/)
})
