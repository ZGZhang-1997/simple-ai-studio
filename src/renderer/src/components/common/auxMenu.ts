import type { Tree } from '@shared/types'
import { childEntries } from '../../store/appStore'
import type { MenuItem } from '../../store/uiStore'

/**
 * 选择辅助窗口中的会话：先是「本会话」（mainId 自己），其余按文件夹逐级弹出。
 * 用于会话名条的「打开辅助窗口」，以及标签页和目录中会话右键菜单的「作为辅助窗口：」。
 */
export function auxSessionItems(tree: Tree, mainId: string, pick: (auxId: string) => void): MenuItem[] {
  const build = (parent: string | null): MenuItem[] =>
    childEntries(tree, parent).map((e) => {
      if (e.kind === 'session') return { label: e.item.title, onClick: () => pick(e.item.id) }
      const sub = build(e.item.id)
      return { label: e.item.name, children: sub.length ? sub : [{ label: '（没有会话）', disabled: true }] }
    })
  return [{ label: '本会话', onClick: () => pick(mainId) }, { separator: true }, ...build(null)]
}

/** 右键菜单中的「作为辅助窗口：」 */
export function auxMenuItem(tree: Tree, mainId: string, pick: (auxId: string) => void): MenuItem {
  return { label: '作为辅助窗口：', children: auxSessionItems(tree, mainId, pick) }
}
