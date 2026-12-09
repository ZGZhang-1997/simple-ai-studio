// 生成免安装压缩包：dist/Simple-AI-Studio-<版本>.zip，解压后得到一个 “Simple AI Studio” 文件夹
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const { version, productName } = JSON.parse(readFileSync('package.json', 'utf8'))
const work = resolve('.pack')
const folder = join(work, productName)
const zip = resolve('dist', `Simple-AI-Studio-${version}.zip`)

rmSync(work, { recursive: true, force: true })
execFileSync(process.execPath, ['node_modules/electron-builder/cli.js', '--win', 'dir'], { stdio: 'inherit' })
renameSync(join(work, 'win-unpacked'), folder)
if (existsSync(join(folder, 'UserData'))) throw new Error('压缩包中不能包含 UserData')

writeFileSync(
  join(folder, 'README.txt'),
  '﻿' +
    [
      `${productName} ${version}（免安装）`,
      '',
      `启动：双击 “${productName}.exe”。请先完整解压，不要在压缩包里直接运行。`,
      '',
      '数据：会话、设置、备份都在本文件夹的 UserData 中。移动或备份时请带上整个文件夹。',
      '',
      '更新：在程序的 设置 → 关于 中检查更新，下载后选择重启即可。',
      '      也可以手动更新：先关闭程序，把新版压缩包解压到本文件夹的上一级，选择“替换目标中的文件”。',
      '      不要先删除旧文件夹，否则 UserData 里的会话会一起被删除。',
      '',
      'API Key：由 Windows 按当前用户加密。换电脑或换 Windows 用户后需要重新填写，会话不受影响。',
      ''
    ].join('\r\n')
)

mkdirSync('dist', { recursive: true })
// dist 中只保留最新版本的压缩包
for (const f of readdirSync('dist')) {
  if (/^Simple-AI-Studio-.*[.]zip$/.test(f)) rmSync(join('dist', f))
}
// 使用 Windows 自带的 bsdtar 生成 zip
execFileSync(join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-a', '-c', '-f', zip, '-C', work, productName], {
  stdio: 'inherit'
})
rmSync(work, { recursive: true, force: true })
console.log(`\n完成：${zip}（${(statSync(zip).size / 1048576).toFixed(1)} MB）`)
