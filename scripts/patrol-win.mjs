#!/usr/bin/env node
// Windows Git Bash launcher for the unchanged, read-only patrol.sh.
// Usage: node <repository>/scripts/patrol-win.mjs (caller cwd may be anywhere).
// Exit: child status unchanged; 2 missing bash; 3 spawn error; 4 signal; 5 unknown termination.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export function findGitBash(env, spawn = spawnSync, exists = existsSync) {
  for (const base of [env.ProgramW6432, env.ProgramFiles].filter(Boolean)) {
    const root = join(base, 'Git')
    for (const rel of ['bin/bash.exe', 'usr/bin/bash.exe']) {
      const bash = join(root, rel)
      if (exists(bash)) return { bash, root }
    }
  }
  const where = spawn('where.exe', ['git'], { encoding: 'utf8', env })
  if (where.error || where.signal || where.status !== 0) return undefined
  for (const line of (where.stdout ?? '').split(/\r?\n/)) {
    if (!line.trim()) continue
    const root = resolve(dirname(line.trim()), '..')
    const bash = join(root, 'bin', 'bash.exe')
    if (exists(bash)) return { bash, root }
  }
  return undefined
}

export function runPatrol({
  env = process.env, spawn = spawnSync, exists = existsSync,
  launcherUrl = import.meta.url, report = message => console.error(message),
} = {}) {
  const git = findGitBash(env, spawn, exists)
  if (!git) { report('patrol-win: Git for Windows bash.exe not found'); return 2 }
  const scripts = dirname(fileURLToPath(launcherUrl))
  const cwd = resolve(scripts, '..')
  const childEnv = { ...env, PATH: [join(git.root, 'usr', 'bin'), join(git.root, 'bin'), env.PATH ?? ''].join(delimiter) }
  let result
  try {
    result = spawn(git.bash, ['--noprofile', '--norc', join(scripts, 'patrol.sh')], {
      cwd, env: childEnv, stdio: ['ignore', 'inherit', 'inherit'],
    })
  } catch (error) {
    report('patrol-win: spawn failed (' + (error?.code ?? 'unknown') + ')'); return 3
  }
  if (result.error) { report('patrol-win: spawn failed (' + (result.error.code ?? 'unknown') + ')'); return 3 }
  if (result.signal) { report('patrol-win: child terminated by signal ' + result.signal); return 4 }
  if (Number.isInteger(result.status) && result.status >= 0) return result.status
  report('patrol-win: child terminated without an exit status'); return 5
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = runPatrol()
}
