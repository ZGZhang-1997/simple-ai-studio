/**
 * macOS：窗口顶部的一条，左端是系统的红黄绿按钮（由主进程定位到这里）；整条可拖动窗口。
 * 菜单只在屏幕顶部的菜单栏中（见 main/macMenu.ts）。
 */
export default function MacTitleBar(): React.JSX.Element {
  return <div className="mac-bar" />
}
