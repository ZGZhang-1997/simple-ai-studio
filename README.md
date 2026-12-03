# Simple AI Studio

简洁、轻量的大模型聊天桌面程序（Electron + React + TypeScript）。目前支持 Google Gemini 和 DeepSeek。

## 功能

- **左侧会话目录**：类似 VS Code Explorer，支持嵌套文件夹、拖拽移动、右键菜单、F2 / 行内重命名；新建会话统一放入「未分类」。展开的文件夹用竖线标出其子文件夹和会话的范围。
  - 「新建临时会话」：同样放入「未分类」，图标为虚线气泡。关闭标签页时若有对话，确认后送入回收站；没有对话则直接删除。从回收站还原后变为普通会话。
  - 「新建文件夹」按钮：选中文件夹时在其中新建子文件夹，否则建在最外层（点击目录空白处可取消选中）；
  - 「折叠」按钮：第一下全部折叠，之后每按一下多展开一层，全部展开后再按回到全部折叠；距上次按键超过 10 秒则重新从全部折叠开始。
- **删除与回收站**：单击选中会话或文件夹后按 Del（或右键删除）移入回收站，文件夹连同子文件夹和会话一起删除；左下角「回收站」可还原到原位置、彻底删除或清空。保存时间在 设置 → 数据 中调整，默认三个月。
- **浏览器式标签页**：打开的会话横排在顶部，可拖动排序、中键关闭、Ctrl+W 关闭、Ctrl+Tab 切换；重启后自动恢复。关闭没有任何对话的会话时直接删除，不进回收站。
- **对话**：提问与回复都左对齐；回复流式显示，并渲染 Markdown（代码高亮、表格、KaTeX 公式），提问保持原文。
  - 新一轮开始生成时，之前的轮次自动收起，只显示提问（过长时省略）和「展开」按钮；
  - 打开历史会话时，所有轮次默认收起。
  - 文字区域和发送框与左右边界保持固定距离，宽度随窗口和侧边栏变化。
- **调用参数**：模型、系统提示词，以及所选厂商支持的参数，每个会话单独保存。模型下拉框按厂商分组，列出已填写 API Key 的厂商的模型；换到其他厂商时，调用参数改用该厂商的默认参数。
  - Gemini：Temperature / Top P / Top K / 最大输出 / 思考预算 / 思考等级 / 显示思考过程 / Google 搜索 / URL 上下文 / Presence & Frequency Penalty / Seed / 停止序列；
  - DeepSeek：Temperature / Top P / 最大输出 / 思考强度 / 显示思考过程 / 停止序列。
- **设置**（左下角，Ctrl+,）：模型配置（顶部选择厂商，分别配置 API Key、API 地址、测试连接、模型列表、默认调用参数；新会话默认模型和网络代理为所有厂商通用）、系统提示词管理、外观（浅色/深色/跟随系统、字号）、数据（打开目录、导出/导入备份）。

## 开发

```bash
npm install
npm run dev        # 开发模式（热更新，F12 打开开发者工具）
npm run typecheck  # 类型检查
npm run dist       # 打包免安装压缩包 → dist/Simple-AI-Studio-<版本>.zip
```

若 Electron 下载缓慢，可先设置镜像：`set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`

开发模式的数据保存在项目的 `dev-data/`，与正式使用的数据互不影响；也可用环境变量 `SAS_USER_DATA=<目录>` 指定其他目录。

## 使用与更新（免安装）

- **下载**：在 [Releases](https://github.com/ZGZhang-1997/simple-ai-studio/releases) 下载最新的 `Simple-AI-Studio-<版本>.zip`（Windows x64）。
- **使用**：解压 zip 得到 `Simple AI Studio` 文件夹，双击其中的 `Simple AI Studio.exe`。文件夹须放在可写的位置（不要放在 Program Files）。
- **数据**：全部在该文件夹的 `UserData\` 中，不使用 `%APPDATA%`。移动、备份时带上整个文件夹即可。
  - `UserData\data\settings.json`：设置
  - `UserData\data\tree.json`：文件夹、会话列表和回收站列表（回收站中会话的内容仍在 `sessions/`，彻底删除时才移除）
  - `UserData\data\sessions\<id>.json`：每个会话的内容
  - `UserData\backups\`：迁移或导入前的自动备份；其余为浏览器内核的缓存和配置
- **API Key**：由 Windows 按当前用户加密（DPAPI），换电脑或换 Windows 用户后需重新填写，会话不受影响。只保存密文：加密失败时提示「密钥加密失败」且不保存该 Key；解密失败时保留原密文，直到填写新的 Key。
- **更新**：关闭程序，把新版 zip 解压到旧文件夹的上一级并选择替换。压缩包不含 `UserData`，数据不会丢失。**不要先删除旧文件夹。**
- **发布新版本**：修改 `package.json` 的 `version` 后执行 `npm run dist`。
- 数据格式发生不兼容变化时，在 `src/main/migrations.ts` 中递增 `CURRENT_SCHEMA_VERSION` 并添加迁移函数；启动时会先把数据完整备份到 `UserData\backups\` 再迁移。只新增字段时无需迁移（加载时自动补齐默认值）。

## 图标

源文件为 `build/icon.svg`，打包使用由它导出的 `build/icon.png`（512×512）。修改 SVG 后需重新导出 PNG。

## 添加新的模型厂商

1. 在 `src/main/providers/` 下新建实现 `ChatProvider` 接口（`listModels` / `streamChat` / `test`）的文件；
2. 在 `src/main/providers/index.ts` 中注册；
3. 在 `src/shared/providers.ts` 的 `PROVIDERS` 中加入默认配置、界面文案和支持的调用参数。
