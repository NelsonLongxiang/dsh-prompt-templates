#!/usr/bin/env node
// 用途: Windows 宿主上的正式巡检启动入口。工具 shell 可能是 PowerShell、PATH 首个 bash 可能是 WSL,
//       这里从 git.exe 位置推导 Git for Windows 的 bash(不写盘符), 按路径运行未改动的 scripts/patrol.sh,
//       不经 stdin(gh 会吞掉脚本), 退出码原样透传。只读, 不改脚本、不改环境配置。
// 用法: node scripts/patrol-win.mjs
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';

function findGitBash() {
  const bases = [process.env.ProgramW6432, process.env.ProgramFiles].filter(Boolean)
  for (const base of bases) for (const rel of ['Git/bin/bash.exe', 'Git/usr/bin/bash.exe']) {
    const p = join(base, rel)
    if (existsSync(p)) return p
  }
  const where = spawnSync('where.exe', ['git'], { encoding: 'utf8' })
  for (const line of (where.stdout ?? '').split(/\r?\n/)) {
    if (!line.trim()) continue
    // <root>/cmd/git.exe -> <root>/bin/bash.exe
    const p = join(line.trim(), '..', '..', 'bin', 'bash.exe')
    if (existsSync(p)) return p
  }
  return undefined
}

const bash = findGitBash()
if (bash === undefined) { console.error('patrol-win: Git for Windows bash.exe not found'); process.exit(1) }
const gitRoot = join(bash, '..', '..')
const env = { ...process.env, PATH: `${join(gitRoot, 'usr', 'bin')}${delimiter}${join(gitRoot, 'bin')}${delimiter}${process.env.PATH}` }
const r = spawnSync(bash, ['--noprofile', '--norc', 'scripts/patrol.sh'], { stdio: ['ignore', 'inherit', 'inherit'], env })
process.exit(r.status ?? 1)