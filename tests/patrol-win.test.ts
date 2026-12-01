import test from 'node:test'
import assert from 'node:assert/strict'
import { delimiter, dirname, join, resolve } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { findGitBash, runPatrol } from '../scripts/patrol-win.mjs'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
function fixture(result: any = { status: 0, signal: null }) {
  const gitBase = join(repo, 'tmp', 'synthetic Program Files')
  const root = join(gitBase, 'Git')
  const calls: any[] = [], errors: string[] = []
  const env = { ProgramFiles: gitBase, PATH: 'original-path', SENTINEL: 'preserved' }
  const spawn = (...args: any[]) => { calls.push(args); return result }
  const exists = (p: string) => p === join(root, 'bin', 'bash.exe')
  const launcherUrl = pathToFileURL(join(repo, 'tmp', 'repo with spaces', 'scripts', 'patrol-win.mjs')).href
  return { root, calls, errors, options: { env, spawn, exists, launcherUrl, report: (s: string) => errors.push(s) } }
}

test('nested/external caller cwd does not change absolute patrol path or repository cwd; spaces stay one argv', () => {
  const original = process.cwd()
  try {
    for (const caller of [join(repo, 'src'), dirname(repo)]) {
      process.chdir(caller)
      const f = fixture()
      assert.equal(runPatrol(f.options), 0)
      const [binary, args, options] = f.calls[0]
      assert.equal(binary, join(f.root, 'bin', 'bash.exe'))
      assert.deepEqual(args, ['--noprofile', '--norc', join(repo, 'tmp', 'repo with spaces', 'scripts', 'patrol.sh')])
      assert.equal(options.cwd, join(repo, 'tmp', 'repo with spaces'))
      assert.deepEqual(options.stdio, ['ignore', 'inherit', 'inherit'])
      assert.equal(options.env.SENTINEL, 'preserved')
      assert.equal(options.env.PATH, [join(f.root, 'usr', 'bin'), join(f.root, 'bin'), 'original-path'].join(delimiter))
      assert.deepEqual(f.errors, [])
      assert.equal(process.cwd(), caller)
    }
  } finally { process.chdir(original) }
})

for (const status of [0, 1, 7]) test('child exit ' + status + ' is passed through', () => {
  const f = fixture({ status, signal: null })
  assert.equal(runPatrol(f.options), status)
  assert.deepEqual(f.errors, [])
})
for (const thrown of [false, true]) test('spawn ' + (thrown ? 'throw' : 'result.error') + ' has visible separate exit 3', () => {
  const f = fixture({ status: null, error: { code: 'EACCES' } })
  if (thrown) f.options.spawn = () => { throw Object.assign(new Error('private-path'), { code: 'EACCES' }) }
  assert.equal(runPatrol(f.options), 3)
  assert.deepEqual(f.errors, ['patrol-win: spawn failed (EACCES)'])
})
test('signal and unknown termination are visible and distinct from patrol failure', () => {
  for (const [result, exit, message] of [
    [{status:null,signal:'SIGTERM'},4,'patrol-win: child terminated by signal SIGTERM'],
    [{status:null,signal:null},5,'patrol-win: child terminated without an exit status'],
  ] as const) {
    const f = fixture(result)
    assert.equal(runPatrol(f.options), exit)
    assert.deepEqual(f.errors, [message])
  }
})
test('missing bash exits 2 and does not launch patrol', () => {
  const f = fixture({status:1,stdout:''}); f.options.exists = () => false
  assert.equal(runPatrol(f.options), 2)
  assert.deepEqual(f.errors, ['patrol-win: Git for Windows bash.exe not found'])
  assert.equal(f.calls.length, 1); assert.equal(f.calls[0][0], 'where.exe')
})
test('usr/bin fallback retains correct Git root', () => {
  const f = fixture()
  f.options.exists = (p: string) => p === join(f.root, 'usr', 'bin', 'bash.exe')
  assert.equal(runPatrol(f.options), 0)
  assert.equal(f.calls[0][2].env.PATH, [join(f.root, 'usr', 'bin'), join(f.root, 'bin'), 'original-path'].join(delimiter))
})
test('where git fallback handles non-default install with spaces and rejects discovery errors', () => {
  const root = join(repo, 'tmp', 'custom Git')
  const env = {PATH:'test'}
  const exists = (p: string) => p === join(root, 'bin', 'bash.exe')
  assert.deepEqual(findGitBash(env, () => ({status:0,stdout:join(root,'cmd','git.exe') + String.fromCharCode(13,10)}), exists), {bash:join(root,'bin','bash.exe'),root})
  assert.equal(findGitBash(env, () => ({status:null,error:{code:'ENOENT'}}), exists), undefined)
})
