// 生成 macOS 版压缩包（须在 macOS 上运行，由 GitHub Actions 调用）：
//   dist/Simple-AI-Studio-<版本>-mac-arm64.zip（Apple 芯片）
//   dist/Simple-AI-Studio-<版本>-mac-x64.zip（Intel 芯片）
// 参数指定芯片（arm64 或 x64，可多个），默认两种都打包；GitHub Actions 中各在对应芯片的主机上打包。
// 解压后得到一个 “Simple AI Studio” 文件夹，内有程序和使用说明。
// 运行前需先 npm run build；在另一种芯片上打包时，须另外安装该芯片的 Typst 编译器。
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

if (process.platform !== 'darwin') throw new Error('macOS 版只能在 macOS 上打包')
const { version, productName } = JSON.parse(readFileSync('package.json', 'utf8'))
const work = resolve('.pack')
mkdirSync('dist', { recursive: true })

const README = [
  `${productName} ${version}（macOS，${'{arch}'}）`,
  '',
  `安装：把 “${productName}.app” 拖到“应用程序”文件夹（也可以放在其他位置）。`,
  '',
  '第一次打开：本程序没有 Apple 开发者签名，双击时系统会提示无法验证开发者。',
  '  1. 在提示框中点“完成”（不要点“移到废纸篓”）；',
  '  2. 打开“系统设置 → 隐私与安全性”，在页面下方找到本程序，点“仍要打开”，再输入密码确认。',
  '  如果提示“已损坏，无法打开”，在“终端”中执行下面这行后再打开（路径按实际位置修改）：',
  `  xattr -dr com.apple.quarantine "/Applications/${productName}.app"`,
  '',
  `数据：会话、设置都保存在 ~/Library/Application Support/${productName} 中，与程序分开。`,
  '      更新程序不影响会话。',
  '',
  '更新：在程序的 设置 → 关于 中检查更新，下载后选择重启即可（程序须放在“应用程序”文件夹中）。',
  '      也可以手动更新：退出程序，用新版的程序替换旧版。',
  '',
  'API Key：保存在“钥匙串”中。更新程序后第一次使用时，系统可能询问是否允许访问钥匙串，',
  '         请点“始终允许”；若仍提示无法读取，在 设置 → 模型api配置 中重新填写即可。',
  ''
].join('\n')

const arches = process.argv.slice(2).length ? process.argv.slice(2) : ['arm64', 'x64']
for (const arch of arches) {
  rmSync(work, { recursive: true, force: true })
  execFileSync(process.execPath, ['node_modules/electron-builder/cli.js', '--mac', 'dir', `--${arch}`], {
    stdio: 'inherit'
  })
  const outDir = readdirSync(work)
    .map((d) => join(work, d))
    .find((d) => statSync(d).isDirectory() && existsSync(join(d, `${productName}.app`)))
  if (!outDir) throw new Error(`没有找到 ${arch} 的 ${productName}.app`)

  const stage = join(work, 'stage', productName)
  mkdirSync(stage, { recursive: true })
  // ditto 保留程序包中的符号链接和签名
  execFileSync('ditto', [join(outDir, `${productName}.app`), join(stage, `${productName}.app`)])
  writeFileSync(join(stage, '使用说明.txt'), README.replace('{arch}', arch === 'arm64' ? 'Apple 芯片' : 'Intel 芯片'))

  const zip = resolve('dist', `Simple-AI-Studio-${version}-mac-${arch}.zip`)
  rmSync(zip, { force: true })
  execFileSync('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', stage, zip])
  // 供启动测试使用
  const keep = resolve('.pack-mac', arch)
  rmSync(keep, { recursive: true, force: true })
  mkdirSync(keep, { recursive: true })
  execFileSync('ditto', [join(stage, `${productName}.app`), join(keep, `${productName}.app`)])
  console.log(`\n完成：${zip}（${(statSync(zip).size / 1048576).toFixed(1)} MB）`)
}
rmSync(work, { recursive: true, force: true })
