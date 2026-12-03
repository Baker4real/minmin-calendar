import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const devtoolsCli = 'D:/Program Files (x86)/Tencent/微信web开发者工具/cli.bat'
const defaultFs = { existsSync }

function defaultRunner(command, args, options) {
  // Git always uses argv with shell=false. Only the fixed official batch file needs cmd.exe;
  // no target path or other user input is interpolated into that invocation.
  return spawnSync(command, args, { ...options, shell: command === devtoolsCli })
}

function samePath(left, right) {
  const a = path.resolve(left)
  const b = path.resolve(right)
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
}

function registeredPaths(output) {
  return output.split(/\r?\n/).filter(line => line.startsWith('worktree ')).map(line => line.slice('worktree '.length))
}

function boundedText(value) {
  return String(value || 'target remains').replace(/\s+/g, ' ').trim().slice(0, 240)
}

function commandFailed(result) {
  return !result || result.status !== 0 || Boolean(result.error)
}

export function removeWorktree({ targetPath, quitDevToolsOnLock = false, runner = defaultRunner, fs = defaultFs } = {}) {
  const suppliedPath = typeof targetPath === 'string' ? targetPath : ''
  if (suppliedPath.length > 4096) {
    return {
      status: 'invalid-arguments',
      path: suppliedPath.slice(0, 512),
      attempts: 0,
      remaining: null,
      message: 'Target path exceeds the 4096-character safety limit'
    }
  }
  if (typeof targetPath !== 'string' || !path.isAbsolute(targetPath)) {
    return {
      status: 'invalid-arguments',
      path: suppliedPath,
      attempts: 0,
      remaining: null,
      message: `Target path must be absolute: ${suppliedPath}`
    }
  }
  const resolved = path.resolve(targetPath)
  const run = (command, args) => {
    try {
      const result = runner(command, args, {
        cwd: root,
        encoding: 'utf8',
        shell: false,
        windowsHide: true,
        maxBuffer: 65536,
        timeout: 30000
      })
      return {
        ...result,
        stdout: String(result?.stdout || ''),
        stderr: String(result?.stderr || '')
      }
    } catch (error) {
      return { status: null, stdout: '', stderr: '', error }
    }
  }

  const before = run('git', ['worktree', 'list', '--porcelain'])
  if (commandFailed(before)) {
    return {
      status: 'remove-failed',
      path: resolved,
      attempts: 0,
      remaining: null,
      message: `Could not list worktrees for ${resolved}; ${boundedText(before?.stderr || before?.error?.message)}`
    }
  }
  const beforePaths = registeredPaths(before.stdout)
  if (beforePaths.length > 0 && samePath(beforePaths[0], resolved)) {
    return {
      status: 'safety-refused',
      path: resolved,
      attempts: 0,
      remaining: true,
      message: `Refusing to remove the main checkout: ${resolved}`
    }
  }
  if (!beforePaths.some(worktree => samePath(worktree, resolved))) {
    return {
      status: 'safety-refused',
      path: resolved,
      attempts: 0,
      remaining: null,
      message: `Target is not a registered worktree: ${resolved}`
    }
  }
  if (!fs.existsSync(resolved)) {
    return {
      status: 'safety-refused',
      path: resolved,
      attempts: 0,
      remaining: false,
      message: `Target directory does not exist: ${resolved}`
    }
  }
  const status = run('git', ['-C', resolved, 'status', '--porcelain'])
  if (commandFailed(status)) {
    return {
      status: 'remove-failed',
      path: resolved,
      attempts: 0,
      remaining: true,
      message: `Could not inspect worktree status for ${resolved}; ${boundedText(status?.stderr || status?.error?.message)}`
    }
  }
  if (status.stdout.trim()) {
    return {
      status: 'safety-refused',
      path: resolved,
      attempts: 0,
      remaining: true,
      message: `Refusing to remove a dirty worktree: ${resolved}`
    }
  }
  let attempts = 1
  let removal = run('git', ['worktree', 'remove', resolved])
  let after = run('git', ['worktree', 'list', '--porcelain'])
  let registrationReadFailed = commandFailed(after)
  let stillRegistered = !registrationReadFailed && registeredPaths(after.stdout).some(worktree => samePath(worktree, resolved))
  let directoryExists = fs.existsSync(resolved)
  const permissionDenied = result => /permission denied|\bE(?:PERM|ACCES)\b|access is denied/i.test(`${result.stdout || ''}\n${result.stderr || ''}\n${result.error?.message || ''}`)
  let quitFailed = false

  if (stillRegistered && permissionDenied(removal) && quitDevToolsOnLock) {
    const quit = run(devtoolsCli, ['quit'])
    if (quit.status === 0 && !quit.error) {
      attempts = 2
      removal = run('git', ['worktree', 'remove', resolved])
      after = run('git', ['worktree', 'list', '--porcelain'])
      registrationReadFailed = commandFailed(after)
      stillRegistered = !registrationReadFailed && registeredPaths(after.stdout).some(worktree => samePath(worktree, resolved))
      directoryExists = fs.existsSync(resolved)
    } else {
      quitFailed = true
    }
  }
  const remaining = stillRegistered || directoryExists

  if (registrationReadFailed) {
    return {
      status: 'remove-failed',
      path: resolved,
      attempts,
      remaining: directoryExists ? true : null,
      message: `Could not verify registration after removal for ${resolved}; ${boundedText(after?.stderr || after?.error?.message)}`
    }
  }

  if (quitFailed) {
    return {
      status: 'remove-failed',
      path: resolved,
      attempts,
      remaining,
      message: `DevTools quit failed; worktree remains: ${resolved}`
    }
  }

  if (!stillRegistered && directoryExists) {
    return {
      status: 'orphaned-directory',
      path: resolved,
      attempts,
      remaining: true,
      message: `Worktree unregistered but directory remains: ${resolved}`
    }
  }

  if (stillRegistered && permissionDenied(removal) && !quitDevToolsOnLock) {
    return {
      status: 'devtools-lock',
      path: resolved,
      attempts,
      remaining: true,
      message: `DevTools lock prevented removal: ${resolved}`
    }
  }

  if (!stillRegistered && !directoryExists) {
    return {
      status: 'removed',
      path: resolved,
      attempts,
      remaining: false,
      message: `Removed worktree: ${resolved}`
    }
  }

  return {
    status: 'remove-failed',
    path: resolved,
    attempts,
    remaining,
    message: `Worktree removal failed: ${resolved}; ${boundedText(removal.stderr || removal.error?.message || status.stderr || before.stderr)}`
  }
}

export function parseArguments(argv) {
  let targetPath
  let quitDevToolsOnLock = false
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--quit-devtools-on-lock' && !quitDevToolsOnLock) {
      quitDevToolsOnLock = true
    } else if (argument === '--path' && targetPath === undefined && argv[index + 1] && !argv[index + 1].startsWith('--')) {
      targetPath = argv[index + 1]
      index += 1
    } else {
      throw new Error('Usage: node tests/tools/worktreeRemove.mjs --path <absolute-target> [--quit-devtools-on-lock]')
    }
  }
  if (targetPath === undefined) throw new Error('Missing required --path <absolute-target>')
  return { targetPath, quitDevToolsOnLock }
}

export function runCli(argv, { runner = defaultRunner, fs = defaultFs, write = line => console.log(line) } = {}) {
  let options
  let report
  try {
    options = parseArguments(argv)
  } catch (error) {
    report = {
      status: 'invalid-arguments',
      path: '',
      attempts: 0,
      remaining: null,
      message: boundedText(error.message)
    }
  }
  if (options) {
    try {
      report = removeWorktree({ ...options, runner, fs })
    } catch (error) {
      report = {
        status: 'remove-failed',
        path: path.isAbsolute(options.targetPath) ? path.resolve(options.targetPath) : options.targetPath.slice(0, 512),
        attempts: 0,
        remaining: null,
        message: `Worktree removal failed: ${boundedText(error.message)}`
      }
    }
  }
  write(JSON.stringify(report))
  if (report.status === 'removed') return 0
  if (report.status === 'invalid-arguments' || report.status === 'safety-refused') return 2
  return 1
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = runCli(process.argv.slice(2))
}
