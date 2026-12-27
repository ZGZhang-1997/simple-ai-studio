// PGFPlots 1.18.3 的宏文件，替换 node-tikzjax 自带的 1.16（不认识 compat=1.17、1.18，也缺少 fillbetween 等库）
import { basename } from 'node:path'
import { dumpMemfs, load } from 'node-tikzjax/dist/bootstrap'

const FILES = import.meta.glob<string>('./pgfplots/*.{tex,sty}', { query: '?raw', import: 'default', eager: true })

let ready: Promise<void> | null = null

/** 载入 TeX 引擎，并把新版 PGFPlots 写入它的内存文件系统（只在第一次执行） */
export function loadTex(): Promise<void> {
  ready ??= load().then(() => {
    const fs = dumpMemfs()
    for (const [path, text] of Object.entries(FILES)) fs.writeFileSync(`/tex_files/${basename(path)}`, text)
  })
  return ready
}
