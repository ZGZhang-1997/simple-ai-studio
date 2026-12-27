// macOS 版的启动测试（GitHub Actions 中在打包后运行）：启动程序，检查
//   页面加载、为红黄绿按钮让出位置（展开、收起侧边栏、全屏）、⌘ 快捷键、数据目录、各图表引擎（含 Typst 原生模块）、
//   程序内更新（下载、替换 .app、重新打开）。
// 截图保存在 .smoke/ 中，随打包结果一起上传，便于查看红黄绿按钮的位置。
import { spawn, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const productName = 'Simple AI Studio'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const out = resolve('.smoke')
mkdirSync(out, { recursive: true })
let fail = 0
const check = (name, ok, detail = '') => {
  if (!ok) fail++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ' ' + detail}`)
}

/** 模拟 GitHub 的 releases/latest 接口：最新版本 99.0.0，安装包为刚打包的压缩包 */
async function updateServer(arch) {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
  const zip = resolve('dist', `Simple-AI-Studio-${version}-mac-${arch}.zip`)
  const size = statSync(zip).size
  const digest = createHash('sha256').update(readFileSync(zip)).digest('hex')
  const server = createServer((req, res) => {
    const base = `http://127.0.0.1:${server.address().port}`
    if (req.url === '/latest') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          tag_name: 'v99.0.0',
          html_url: base + '/page',
          assets: [
            {
              name: `Simple-AI-Studio-99.0.0-mac-${arch}.zip`,
              browser_download_url: base + '/dl.zip',
              size,
              digest: 'sha256:' + digest
            }
          ]
        })
      )
    } else if (req.url === '/dl.zip') {
      res.writeHead(200, { 'content-length': size })
      createReadStream(zip).pipe(res)
    } else {
      res.writeHead(404)
      res.end()
    }
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return { url: `http://127.0.0.1:${server.address().port}/latest`, close: () => server.close() }
}

async function run(arch, port) {
  const exe = resolve('.pack-mac', arch, `${productName}.app`, 'Contents', 'MacOS', productName)
  check(`${arch}: 程序存在`, existsSync(exe), exe)
  const arches = execFileSync('lipo', ['-archs', exe]).toString().trim()
  check(`${arch}: 芯片架构`, arches === (arch === 'x64' ? 'x86_64' : arch), arches)
  try {
    execFileSync('codesign', ['--verify', '--deep', '--strict', resolve('.pack-mac', arch, `${productName}.app`)])
    check(`${arch}: 临时签名有效`, true)
  } catch (e) {
    check(`${arch}: 临时签名有效`, false, String(e.stderr ?? e.message))
  }
  // 不指定 SAS_USER_DATA：检查默认的数据目录
  const dataDir = join(homedir(), 'Library', 'Application Support', productName)
  rmSync(dataDir, { recursive: true, force: true })
  const update = await updateServer(arch)
  const p = spawn(exe, [`--remote-debugging-port=${port}`], {
    stdio: ['ignore', 'inherit', 'inherit'],
    env: { ...process.env, SAS_UPDATE_URL: update.url }
  })
  let exited = null
  p.on('exit', (code, signal) => (exited = `${code ?? signal}`))
  try {
    let target
    // Intel 版在 Rosetta 下第一次启动要先转译，较慢
    const limit = arch === 'x64' ? 600 : 120
    for (let i = 0; i < limit && !target && exited === null; i++) {
      await sleep(500)
      if (i % 60 === 59) console.log(`（${arch}：已等待 ${(i + 1) / 2} 秒）`)
      try {
        const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
        target = list.find((x) => x.type === 'page' && !x.url.includes('auxWindow'))
      } catch {}
    }
    check(`${arch}: 窗口打开`, !!target, exited === null ? '' : `程序已退出：${exited}`)
    if (!target) return
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((r) => (ws.onopen = r))
    let n = 0
    const cb = new Map()
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data)
      if (d.id) cb.get(d.id)?.(d.result)
    }
    const send = (method, params = {}) =>
      new Promise((r) => {
        cb.set(++n, r)
        ws.send(JSON.stringify({ id: n, method, params }))
      })
    const ev = async (expression) =>
      (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.value
    for (let i = 0; i < 60 && !(await ev(`!!document.querySelector('.app')`)); i++) await sleep(500)
    check(`${arch}: 页面加载`, await ev(`!!document.querySelector('.app')`))
    check(`${arch}: platform`, (await ev(`window.api.platform`)) === 'darwin')
    const pad = await ev(`getComputedStyle(document.querySelector('.sidebar-head')).paddingLeft`)
    check(`${arch}: 标题左侧为红黄绿按钮让出位置`, pad === '76px', String(pad))
    const shown = await ev(`window.api.getInitialState().then(s=>s.dataDir)`)
    check(`${arch}: 数据目录`, shown === join(dataDir, 'data') && existsSync(join(dataDir, 'data')), String(shown))
    // 新建会话，检查发送框中的快捷键提示
    await ev(`document.querySelector('.welcome .btn-primary')?.click()`)
    await sleep(1000)
    check(`${arch}: ⌘+Enter`, (await ev(`document.querySelector('.send-btn')?.textContent`)) === '⌘+Enter')
    // 图表引擎
    const diagrams = {
      typst: '#assert(sys.version >= version(0, 15, 0))\n$ x^2 + y^2 = z^2 $',
      plantuml: '@startuml\nclass A\nclass B\nA --> B\n@enduml',
      graphviz: 'digraph { a -> b }',
      d2: 'a -> b',
      tikz: String.raw`\begin{tikzpicture}\draw (0,0) -- (1,1);\end{tikzpicture}`,
      pgfplots: String.raw`\pgfplotsset{compat=1.18}\begin{tikzpicture}\begin{axis}\addplot{x};\end{axis}\end{tikzpicture}`
    }
    for (const [kind, code] of Object.entries(diagrams)) {
      const r = await ev(
        `window.api.renderDiagram(${JSON.stringify(kind)}, ${JSON.stringify(code)}).then(r=>JSON.stringify({ok:r.ok,err:r.ok?'':r.error,len:(r.svg||'').length}))`
      )
      const res = JSON.parse(r ?? '{}')
      check(`${arch}: 图表 ${kind}`, res.ok && res.len > 100, r)
    }
    const shot = await send('Page.captureScreenshot', { format: 'png' })
    if (shot?.data) {
      writeFileSync(join(out, `page-${arch}.png`), Buffer.from(shot.data, 'base64'))
    }
    // 整个屏幕（含系统绘制的红黄绿按钮）；没有屏幕录制权限时跳过
    const screen = (name) => {
      try {
        execFileSync('screencapture', ['-x', join(out, `screen-${arch}-${name}.png`)], { timeout: 15000 })
      } catch (e) {
        console.log(`（截屏失败，跳过：${e.message}）`)
      }
    }
    screen('expanded')
    // 收起侧边栏：「显示侧边栏」下移，标签栏右移
    await ev(`document.querySelector('.sidebar-toggle').click()`)
    await sleep(800)
    const rail = await ev(
      `JSON.stringify({head:document.querySelector('.rail-head').childElementCount, tab:Math.round(document.querySelector('.tabs-scroll').getBoundingClientRect().left)})`
    )
    check(`${arch}: 收起侧边栏`, rail === '{"head":0,"tab":76}', String(rail))
    screen('collapsed')
    // 全屏：红黄绿按钮隐藏，恢复原来的布局
    await send('Runtime.evaluate', {
      expression: 'document.documentElement.requestFullscreen()',
      userGesture: true,
      awaitPromise: true
    })
    let full = false
    for (let i = 0; i < 20 && !full; i++) {
      await sleep(500)
      full = await ev(`document.documentElement.classList.contains('fullscreen')`)
    }
    check(`${arch}: 全屏`, full && (await ev(`document.querySelector('.rail-head').childElementCount`)) === 1)
    screen('fullscreen')
    await ev('document.exitFullscreen()')
    let left = false
    for (let i = 0; i < 20 && !left; i++) {
      await sleep(500)
      left = !(await ev(`document.documentElement.classList.contains('fullscreen')`))
    }
    check(`${arch}: 退出全屏`, left)
    await sleep(1000)
    screen('after-fullscreen')
    // 程序内更新：本机模拟 GitHub 接口，用刚打包的压缩包当作「新版本」，检查下载、替换 .app 并重新打开
    const app = resolve('.pack-mac', arch, `${productName}.app`)
    const marker = join(app, 'Contents', 'old-version-marker')
    writeFileSync(marker, 'old')
    const nav = (t) => `[...document.querySelectorAll('.settings-nav-item')].find(b=>b.textContent.includes('${t}'))`
    const btn = (t) => `[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='${t}')`
    await ev(
      `[...document.querySelectorAll('.rail-btn')].find(b=>(b.title||b.dataset.tip||'').startsWith('设置')).click()`
    )
    await sleep(300)
    await ev(`${nav('关于')}.click()`)
    await ev(`${btn('检查更新')}.click()`)
    let line = ''
    for (let i = 0; i < 40 && !line.includes('下载'); i++) {
      await sleep(250)
      line = (await ev(`document.querySelector('.update-line')?.innerText ?? ''`)) || ''
    }
    check(`${arch}: 检查到新版本`, line.includes('有新版本 99.0.0') && line.includes('下载'), JSON.stringify(line))
    await ev(`${btn('下载')}?.click()`)
    let asked = false
    for (let i = 0; i < 240 && !asked; i++) {
      await sleep(500)
      asked = (await ev(`document.querySelector('.dialog-title')?.textContent`)) === '下载已完成，是否重启程序以更新？'
    }
    if (!asked) console.log('  状态：', await ev(`document.querySelector('.card:last-child')?.innerText`))
    check(`${arch}: 下载完成并询问是否重启`, asked)
    screen('update-dialog')
    if (asked) {
      await ev(`${btn('是')}.click()`)
      for (let i = 0; i < 60 && exited === null; i++) await sleep(500)
      check(`${arch}: 程序关闭`, exited !== null)
      // 新版本启动后读取替换结果并删除下载的文件
      const work = join(tmpdir(), 'simple-ai-studio-update')
      let cleaned = false
      for (let i = 0; i < 240 && !cleaned; i++) {
        await sleep(500)
        cleaned = !existsSync(work)
      }
      if (!cleaned) {
        try {
          console.log('  结果：', readFileSync(join(work, 'result.txt'), 'utf8'))
        } catch {}
      }
      check(`${arch}: 替换后重新打开并清理`, cleaned)
      check(`${arch}: .app 已替换`, existsSync(app) && !existsSync(marker) && !existsSync(`${app}.old`))
      try {
        execFileSync('codesign', ['--verify', '--deep', '--strict', app])
        check(`${arch}: 替换后签名有效`, true)
      } catch (e) {
        check(`${arch}: 替换后签名有效`, false, String(e.stderr ?? e.message))
      }
      let running = ''
      try {
        running = execFileSync('pgrep', ['-f', `${app}/Contents/MacOS/${productName}`])
          .toString()
          .trim()
      } catch {}
      check(`${arch}: 新版本正在运行`, !!running)
      screen('after-update')
      try {
        execFileSync('pkill', ['-f', `${app}/Contents/MacOS/`])
      } catch {}
      await sleep(2000)
    }
    ws.close()
  } finally {
    // 等程序完全退出（单实例锁释放）后再启动下一个
    if (exited === null) {
      const done = new Promise((r) => p.once('exit', r))
      p.kill()
      await Promise.race([done, sleep(10000)])
      if (exited === null) p.kill('SIGKILL')
      await sleep(1000)
    }
    update.close()
  }
}

// 参数指定芯片（默认为本机的芯片）
for (const arch of process.argv.slice(2).length ? process.argv.slice(2) : [process.arch]) await run(arch, 9301)
console.log(fail ? `${fail} 项失败` : '全部通过')
process.exit(fail ? 1 : 0)
