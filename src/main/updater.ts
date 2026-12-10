import { app, BrowserWindow, dialog, net } from 'electron'
import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants, createReadStream, createWriteStream, existsSync, promises as fs } from 'node:fs'
import { once } from 'node:events'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import originalFs from 'original-fs'
import type { UpdateCheck, UpdateProgress } from '@shared/types'

/**
 * 程序内更新：从 GitHub Release 检查新版本、下载对应的压缩包并解压，
 * 退出后由一个脚本把新版本的文件覆盖到程序所在位置，再重新打开程序。
 *   - Windows：覆盖 exe 所在文件夹中的程序文件（不动 UserData）
 *   - macOS：替换整个 .app（数据在「应用程序支持」中，不受影响）
 * 下载走 session.defaultSession，即「网络环境」中的代理设置。
 */

const REPO = 'ZGZhang-1997/simple-ai-studio'
const LATEST_URL = `https://api.github.com/repos/${REPO}/releases/latest`
const DOWNLOAD_PREFIX = `https://github.com/${REPO}/releases/download/`
const PRODUCT = 'Simple AI Studio'
/** 下载时超过这么久没有收到数据就放弃 */
const STALL_MS = 60_000

/** 仅用于测试：把检查地址指向本机的模拟服务器 */
const testUrl = ((): string | null => {
  const u = process.env['SAS_UPDATE_URL']
  return u && /^http:\/\/127\.0\.0\.1[:/]/.test(u) ? u : null
})()

const workDir = (): string => join(app.getPath('temp'), 'simple-ai-studio-update')
const extractDir = (): string => join(workDir(), 'new')
const statePath = (): string => join(workDir(), 'state.json')
const resultPath = (): string => join(workDir(), 'result.txt')

interface Asset {
  name: string
  url: string
  size: number
  /** GitHub 提供的校验值，形如 sha256:<hex> */
  digest: string
}
interface Latest {
  version: string
  page: string
  asset: Asset | null
}

let latest: Latest | null = null
let downloading = false

function parseVersion(v: string): number[] {
  return v
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0)
}
function isNewer(a: string, b: string): boolean {
  const x = parseVersion(a)
  const y = parseVersion(b)
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0)
  }
  return false
}

const assetName = (version: string): string =>
  process.platform === 'darwin'
    ? `Simple-AI-Studio-${version}-mac-${process.arch}.zip`
    : `Simple-AI-Studio-${version}.zip`

/** macOS：当前运行的 .app；Windows：exe 所在文件夹 */
const installTarget = (): string =>
  process.platform === 'darwin' ? resolve(process.execPath, '../../..') : dirname(process.execPath)

/** 能否自动替换；不能时返回原因 */
async function installBlocker(): Promise<string> {
  if (!app.isPackaged) return '开发模式下不能自动更新'
  if (process.platform !== 'win32' && process.platform !== 'darwin') return '当前系统不支持自动更新'
  const target = installTarget()
  if (process.platform === 'darwin' && target.includes('/AppTranslocation/')) {
    return '请先把程序拖到「应用程序」文件夹，再从那里打开'
  }
  try {
    await fs.access(process.platform === 'darwin' ? dirname(target) : target, constants.W_OK)
    if (process.platform === 'darwin') await fs.access(target, constants.W_OK)
  } catch {
    return '程序所在的位置不可写'
  }
  return ''
}

function friendly(e: unknown): string {
  const err = e as Error
  if (err.name === 'TimeoutError' || err.name === 'AbortError') return '连接超时，请检查网络或代理设置'
  const msg = err.message ?? String(e)
  if (/ERR_PROXY_CONNECTION_FAILED/.test(msg)) return '代理连接失败，请检查 设置 → 网络环境'
  if (/ERR_(CONNECTION|NAME_NOT_RESOLVED|INTERNET_DISCONNECTED|TIMED_OUT|NETWORK)/.test(msg)) {
    return '网络连接失败，请检查网络或代理设置'
  }
  return msg
}

export async function checkUpdate(): Promise<UpdateCheck> {
  const current = app.getVersion()
  try {
    const res = await net.fetch(testUrl ?? LATEST_URL, {
      cache: 'no-store',
      credentials: 'omit',
      headers: { Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(15_000)
    })
    if (res.status === 403 || res.status === 429) {
      return { status: 'error', error: 'GitHub 暂时限制了访问次数，请过一会儿再试' }
    }
    if (!res.ok) return { status: 'error', error: `GitHub 返回 HTTP ${res.status}` }
    const data = (await res.json()) as {
      tag_name?: string
      html_url?: string
      assets?: { name: string; browser_download_url: string; size: number; digest?: string | null }[]
    }
    const version = (data.tag_name ?? '').replace(/^v/i, '')
    if (!/^\d+\.\d+\.\d+$/.test(version)) return { status: 'error', error: '未能识别最新版本号' }
    if (!isNewer(version, current)) {
      latest = null
      return { status: 'latest', version: current }
    }
    const a = data.assets?.find((x) => x.name === assetName(version))
    const urlOk =
      a &&
      (testUrl
        ? a.browser_download_url.startsWith('http://127.0.0.1')
        : a.browser_download_url.startsWith(DOWNLOAD_PREFIX))
    latest = {
      version,
      page: data.html_url ?? `https://github.com/${REPO}/releases/latest`,
      asset: a && urlOk ? { name: a.name, url: a.browser_download_url, size: a.size, digest: a.digest ?? '' } : null
    }
    return {
      status: 'available',
      version,
      page: latest.page,
      hasAsset: !!latest.asset,
      size: latest.asset?.size ?? 0,
      downloaded: latest.asset ? await downloadedBytes(version, latest.asset) : 0,
      blocker: await installBlocker()
    }
  } catch (e) {
    return { status: 'error', error: friendly(e) }
  }
}

const extractedApp = (): string =>
  join(extractDir(), PRODUCT, process.platform === 'darwin' ? `${PRODUCT}.app` : `${PRODUCT}.exe`)

async function readState(): Promise<{ version: string } | null> {
  try {
    return JSON.parse(await fs.readFile(statePath(), 'utf8'))
  } catch {
    return null
  }
}

const run = promisify(execFile)

/** 删除文件夹。Electron 的 fs 把 .asar 文件当作文件夹，解压出的新版本中有 app.asar，因此用不做这一处理的 original-fs */
const removeDir = (dir: string): Promise<void> =>
  originalFs.promises.rm(dir, { recursive: true, force: true, maxRetries: 3 })

async function extract(zip: string): Promise<void> {
  await removeDir(extractDir())
  await fs.mkdir(extractDir(), { recursive: true })
  if (process.platform === 'darwin') {
    // ditto 保留 .app 中的符号链接和权限
    await run('/usr/bin/ditto', ['-x', '-k', zip, extractDir()])
  } else {
    await run(
      join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'tar.exe'),
      ['-xf', zip, '-C', extractDir()],
      {
        windowsHide: true
      }
    )
  }
  if (!existsSync(extractedApp())) throw new Error('压缩包内容不完整')
}

/** 未下载完的压缩包：记录对应的版本和文件，下次继续下载 */
interface PartialDownload {
  version: string
  name: string
  size: number
  digest: string
}
const partialPath = (): string => join(workDir(), 'partial.json')
const partFile = (a: Asset): string => join(workDir(), `${a.name}.part`)

async function readPartial(): Promise<PartialDownload | null> {
  try {
    return JSON.parse(await fs.readFile(partialPath(), 'utf8'))
  } catch {
    return null
  }
}

/** 已下载的字节数（与该版本的压缩包对应时） */
async function downloadedBytes(version: string, a: Asset): Promise<number> {
  const p = await readPartial()
  if (!p || p.version !== version || p.name !== a.name || p.size !== a.size || p.digest !== a.digest) return 0
  try {
    const n = (await fs.stat(partFile(a))).size
    return n <= a.size ? n : 0
  } catch {
    return 0
  }
}

/** 把已下载的部分计入校验 */
async function hashExisting(file: string, hash: ReturnType<typeof createHash>): Promise<void> {
  const stream = createReadStream(file)
  for await (const chunk of stream) hash.update(chunk as Buffer)
}

class CorruptDownload extends Error {}

/** 下载（或从 offset 处继续下载）到 file，返回下载完成后的校验值 */
async function fetchAsset(a: Asset, file: string, offset: number, send: (p: UpdateProgress) => void): Promise<string> {
  const hash = createHash('sha256')
  const ctrl = new AbortController()
  let stall = setTimeout(() => ctrl.abort(), STALL_MS)
  try {
    const res = await net.fetch(a.url, {
      cache: 'no-store',
      credentials: 'omit',
      signal: ctrl.signal,
      headers: offset > 0 ? { Range: `bytes=${offset}-` } : undefined
    })
    if (res.status === 416) throw new CorruptDownload('已下载的部分无效')
    if (!res.ok || !res.body) throw new Error(`下载失败：HTTP ${res.status}`)
    // 服务器不支持续传（返回整个文件）时从头开始
    let start = 0
    if (offset > 0 && res.status === 206) {
      const m = /^bytes (\d+)-/.exec(res.headers.get('content-range') ?? '')
      if (!m || Number(m[1]) !== offset) throw new CorruptDownload('服务器返回的续传位置不对')
      start = offset
      await hashExisting(file, hash)
    }
    const out = createWriteStream(file, { flags: start > 0 ? 'a' : 'w' })
    let received = start
    let lastSent = 0
    send({ phase: 'download', received, total: a.size })
    const reader = res.body.getReader()
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        clearTimeout(stall)
        stall = setTimeout(() => ctrl.abort(), STALL_MS)
        hash.update(value)
        received += value.length
        if (!out.write(value)) await once(out, 'drain')
        if (Date.now() - lastSent > 100) {
          lastSent = Date.now()
          send({ phase: 'download', received, total: a.size })
        }
      }
    } finally {
      out.end()
      await once(out, 'close')
    }
    send({ phase: 'download', received, total: a.size })
    if (received > a.size) {
      await fs.rm(file, { force: true })
      throw new Error('下载的文件大小不对，请重新下载')
    }
    if (received !== a.size) throw new Error('下载中断，可以继续下载')
    return hash.digest('hex')
  } finally {
    clearTimeout(stall)
  }
}

/**
 * 下载并解压最近一次检查到的新版本；进度通过 update:progress 发给页面。
 * 未下载完的部分保留在临时文件夹中（关闭程序后也保留），再次下载同一版本时从中断处继续。
 */
export async function downloadUpdate(
  win: BrowserWindow | null
): Promise<{ ok: true } | { ok: false; error: string; downloaded: number }> {
  const target = latest
  if (!target?.asset) return { ok: false, error: '没有可下载的新版本，请重新检查更新', downloaded: 0 }
  if (downloading) return { ok: false, error: '正在下载中', downloaded: 0 }
  const blocker = await installBlocker()
  if (blocker) return { ok: false, error: blocker, downloaded: 0 }
  downloading = true
  const asset = target.asset
  const send = (p: UpdateProgress): void => {
    if (win && !win.isDestroyed()) win.webContents.send('update:progress', p)
  }
  const file = partFile(asset)
  try {
    // 之前已下载并解压过同一版本（例如上次选了「否」）：直接使用
    if ((await readState())?.version === target.version && existsSync(extractedApp())) {
      send({ phase: 'download', received: asset.size, total: asset.size })
      return { ok: true }
    }
    let offset = await downloadedBytes(target.version, asset)
    if (offset === 0) {
      // 其他版本的下载、解压结果都不再需要
      await removeDir(workDir())
      await fs.mkdir(workDir(), { recursive: true })
      const info: PartialDownload = {
        version: target.version,
        name: asset.name,
        size: asset.size,
        digest: asset.digest
      }
      await fs.writeFile(partialPath(), JSON.stringify(info))
    }
    const expected = asset.digest.replace(/^sha256:/i, '').toLowerCase()
    let actual: string
    try {
      if (offset === asset.size) {
        // 上次已下载完（解压前中断）：只需校验
        const hash = createHash('sha256')
        await hashExisting(file, hash)
        actual = hash.digest('hex')
        send({ phase: 'download', received: offset, total: asset.size })
      } else {
        actual = await fetchAsset(asset, file, offset, send)
      }
    } catch (e) {
      if (!(e instanceof CorruptDownload)) throw e
      // 已下载的部分不能续传：从头下载
      offset = 0
      actual = await fetchAsset(asset, file, 0, send)
    }
    if (expected && actual !== expected) {
      await fs.rm(file, { force: true })
      throw new Error('下载的文件校验不一致，请重新下载')
    }

    send({ phase: 'extract', received: asset.size, total: asset.size })
    await extract(file)
    await fs.rm(file, { force: true })
    await fs.rm(partialPath(), { force: true })
    await fs.writeFile(statePath(), JSON.stringify({ version: target.version }))
    return { ok: true }
  } catch (e) {
    // 网络中断等：保留已下载的部分，下次继续
    return { ok: false, error: friendly(e), downloaded: await downloadedBytes(target.version, asset) }
  } finally {
    downloading = false
  }
}

// 退出后执行的替换脚本（只含 ASCII；路径通过参数传入）。
// Node 在 Windows 上把子进程放进「父进程退出即结束」的作业对象，而 detached 的 PowerShell 没有控制台、
// 不执行脚本就退出；因此分两步：程序启动的 PowerShell（-Launch）再用 Start-Process 启动一个隐藏的
// PowerShell 执行替换（孙进程不受该作业对象限制），然后立即退出，程序等它退出后再关闭
const WIN_SCRIPT = `param([int]$ProcId, [string]$Src, [string]$Dst, [string]$Exe, [string]$Result, [switch]$Launch)
$ErrorActionPreference = 'SilentlyContinue'
if ($Launch) {
  function Q($s) { '"' + $s.TrimEnd('\\') + '"' }
  $a = @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', (Q $PSCommandPath), '-ProcId', $ProcId,
    '-Src', (Q $Src), '-Dst', (Q $Dst), '-Exe', (Q $Exe), '-Result', (Q $Result))
  $p = Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -WindowStyle Hidden -ArgumentList $a -PassThru
  if ($p) { exit 0 } else { exit 1 }
}
$Log = $Result + '.log'
function Log($m) { Add-Content -LiteralPath $Log -Value ((Get-Date -Format 'HH:mm:ss.fff') + ' ' + $m) }
Log "start, waiting for $ProcId"
Wait-Process -Id $ProcId -Timeout 30
Log 'main process exited'
# also wait for the helper processes (renderer, GPU ...) started from the program folder
$prefix = $Dst.TrimEnd('\\') + '\\'
$deadline = (Get-Date).AddSeconds(30)
while ((Get-Date) -lt $deadline) {
  $busy = @(Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase) })
  if ($busy.Count -eq 0) { break }
  Start-Sleep -Milliseconds 200
}
Log ('busy: ' + (($busy | ForEach-Object { $_.Id }) -join ','))
& robocopy $Src $Dst /E /R:10 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
$code = $LASTEXITCODE
Log "robocopy $code"
if ($code -lt 8) { Set-Content -LiteralPath $Result -Value 'ok' } else { Set-Content -LiteralPath $Result -Value "robocopy $code" }
Start-Process -FilePath $Exe
Log 'restarted'
`

const MAC_SCRIPT = `#!/bin/bash
pid="$1"; new="$2"; app="$3"; result="$4"
for i in $(seq 1 300); do kill -0 "$pid" 2>/dev/null || break; sleep 0.1; done
sleep 0.5
old="$app.old-$$"
if mv "$app" "$old" && mv "$new" "$app"; then
  rm -rf "$old"
  xattr -dr com.apple.quarantine "$app" 2>/dev/null
  echo ok > "$result"
else
  [ -d "$old" ] && [ ! -e "$app" ] && mv "$old" "$app"
  echo "move failed" > "$result"
fi
open "$app"
`

/** 启动替换脚本并关闭程序；脚本等程序退出后覆盖文件，再重新打开程序 */
export async function installUpdate(win: BrowserWindow | null): Promise<string> {
  const blocker = await installBlocker()
  if (blocker) return blocker
  if (!existsSync(extractedApp())) return '没有找到已下载的新版本，请重新下载'
  await fs.rm(resultPath(), { force: true })
  const target = installTarget()
  if (process.platform === 'darwin') {
    const script = join(workDir(), 'install.sh')
    await fs.writeFile(script, MAC_SCRIPT, { mode: 0o755 })
    spawn('/bin/bash', [script, String(process.pid), extractedApp(), target, resultPath()], {
      detached: true,
      stdio: 'ignore'
    }).unref()
  } else {
    const script = join(workDir(), 'install.ps1')
    await fs.writeFile(script, WIN_SCRIPT)
    const ps = join(
      process.env['SystemRoot'] ?? 'C:\\Windows',
      'System32',
      'WindowsPowerShell',
      'v1.0',
      'powershell.exe'
    )
    const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Launch']
    args.push('-ProcId', String(process.pid), '-Src', join(extractDir(), PRODUCT), '-Dst', target)
    args.push('-Exe', join(target, `${PRODUCT}.exe`), '-Result', resultPath())
    const launcher = spawn(ps, args, { stdio: 'ignore', windowsHide: true })
    const code = await new Promise<number | null>((done) => {
      launcher.on('exit', done)
      launcher.on('error', () => done(-1))
      setTimeout(() => done(-2), 20_000)
    })
    if (code !== 0) return `无法启动更新程序（${code}）`
  }
  // 正常关闭窗口（先保存未写盘的数据），窗口全部关闭后程序退出
  if (win && !win.isDestroyed()) win.close()
  else app.quit()
  return ''
}

/** 启动时：报告上次更新的结果，并清理下载的文件 */
export async function finishPreviousUpdate(win: BrowserWindow | null): Promise<void> {
  let result: string
  try {
    result = (await fs.readFile(resultPath(), 'utf8')).trim()
  } catch {
    // 没有执行过替换：只清理已过时的下载（保留比当前更新、还没安装的版本）
    const kept = (await readState()) ?? (await readPartial())
    if (!kept || !isNewer(kept.version, app.getVersion())) {
      await removeDir(workDir()).catch(() => undefined)
    }
    return
  }
  if (result === 'ok') {
    await removeDir(workDir()).catch(() => undefined)
    return
  }
  await fs.rm(resultPath(), { force: true }).catch(() => undefined)
  const where = process.platform === 'darwin' ? '新版本的 Simple AI Studio.app' : '其中的文件'
  const opts: Electron.MessageBoxOptions = {
    type: 'error',
    title: '更新失败',
    message: '未能用新版本替换程序文件',
    detail: `${result}\n\n已下载的新版本在：\n${join(extractDir(), PRODUCT)}\n可以关闭程序后手动把${where}复制到程序所在的位置。`
  }
  if (win) await dialog.showMessageBox(win, opts)
  else await dialog.showMessageBox(opts)
}
