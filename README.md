# Simple AI Studio

简洁、轻量的大模型聊天桌面程序（Electron + React + TypeScript）。目前支持 Google Gemini 和 DeepSeek。

## 功能

- **左侧会话目录**：类似 VS Code Explorer，支持嵌套文件夹、拖拽移动、右键菜单、F2 / 行内重命名；新建会话统一放入「未分类」。展开的文件夹用竖线标出其子文件夹和会话的范围，子项的高亮和选中框不越过这条竖线。
  - 单击文件夹先选中（高亮），已选中时再单击才展开或收起；
  - 「新建临时会话」：同样放入「未分类」，图标为虚线气泡。关闭标签页时若有对话，确认后送入回收站；没有对话则直接删除。从回收站还原后变为普通会话。也可以在目录树的右键菜单或会话顶栏右端点「转为正式会话」（名称仍为「临时会话」的改为「新会话」）。
  - 「新建文件夹」按钮：选中文件夹时在其中新建子文件夹，否则建在最外层（点击目录空白处可取消选中）；
  - 「折叠」按钮：第一下全部折叠，之后每按一下多展开一层，全部展开后再按回到全部折叠；距上次按键超过 10 秒则重新从全部折叠开始。
- **删除与回收站**：单击选中会话或文件夹后按 Del（或右键删除）移入回收站，文件夹连同子文件夹和会话一起删除；左下角「回收站」可还原到原位置、彻底删除或清空。保存时间在 设置 → 数据 中调整，默认三个月。
- **浏览器式标签页**：打开的会话横排在顶部，可拖动排序、中键关闭、Ctrl+W 关闭、Ctrl+Tab 切换；重启后自动恢复。关闭没有任何对话的会话时直接删除，不进回收站。
- **对话**：提问与回复都左对齐；回复流式显示，并渲染 Markdown（代码高亮、表格、KaTeX 公式），提问保持原文。
  - Ctrl+Enter 发送，Enter 换行；
  - 新一轮开始生成时，之前的轮次自动收起，只显示提问（过长时省略）和「展开」按钮；
  - 打开历史会话时，所有轮次默认收起。
  - 顶栏显示会话名（新会话统一叫「新会话」，可点旁边的笔形按钮重命名）和「共 N 轮对话」；「全部收起 / 全部展开」作用于所有轮次。
  - 发送时，之前各轮的提问和回复都作为上下文传给模型（出错或没有回复文字的轮次除外）。某一轮点「不作为上下文传入」后，之后的对话不再带上它，只作记录；这样的轮次以虚线边框和「不作为上下文」标签区分，可随时恢复。
  - 展开的一轮在回复左侧显示目录：由回复 Markdown 中的标题，以及带序号的加粗项生成：有序列表中以加粗文字开头的项（如「1. **Mermaid**（最主流）」），或以带汉字/阿拉伯数字序号的加粗文字开头的段落、列表项（如「**一、安装方法**」「**(1) 参数**」），列为其上方标题的下一级；没有序号的加粗项（如「**主要优势：**」）不收入，至少两条时显示；对话区较窄时不显示。滚动时高亮当前所在的条目，点击跳转。拖动目录右侧可调整宽度（所有会话共用，双击恢复默认）。顶栏「显示目录 / 隐藏目录」只作用于当前会话，新会话默认显示。
  - 有思考过程的模型（Gemini 思考模型、DeepSeek）会显示思考内容，默认收起，点「思考过程」展开。
  - 生成过程中停在底部时自动跟随新内容；按住滚动条拖到底端，松开后回到最底部并继续跟随。
  - 发送框浮在对话区下方，滚动条贯通到窗口底部；内容滚到底时最后一段停在发送框上方。
  - 查看展开的一轮时，向下滚动，提问停在顶部（与顶栏之间留一点空隙），直到这一轮整体滚出；很长的提问在框内滚动（最多占窗口高度的 40%）。
  - 文字区域和发送框与左右边界保持固定距离，宽度随窗口和侧边栏变化。
  - 模型生成的图片默认显示得较窄，可「加宽」到对话区宽度，可「下载」（选择保存位置，保持原格式）。
- **图表渲染**：回复中以下代码块默认显示渲染结果，可点「显示原代码」切换，渲染失败时显示原因和代码。生成中的回复里，代码块结束后才渲染。图表可「加宽」「下载」（PNG 或 SVG）。
  - 本机离线渲染：Mermaid、Graphviz / DOT、D2、SVG、Vega-Lite（也识别带 Vega-Lite `$schema` 的 json）、LaTeX — TikZ、LaTeX — PGFPlots（`tikz`、`pgfplots`，以及含 tikzpicture 的 `latex`/`tex`）、Typst；
  - HTML + CSS + JavaScript：在沙箱预览框中运行（独立来源，不能访问程序和本机文件），预览框可拖动右下角调整高度，其中的链接用系统浏览器打开；
  - PlantUML：需要 Java，程序内无法离线渲染，默认发送到 PlantUML 官方服务器生成图片（设置 → 外观 → 图表渲染 中可关闭或改用自己部署的服务器）；
  - Asymptote：需要本机安装 Asymptote（及 LaTeX、dvisvgm），未安装时提示；
  - TikZ / PGFPlots 使用内置的 TeX 引擎（node-tikzjax），只支持其自带的宏包（tikz、pgfplots、amsmath、amssymb、circuitikz、tikz-cd、chemfig 等），不支持中文；
  - Vega-Lite 引用的在线数据经程序的代理设置获取，相对路径（如 `data/cars.json`）按 vega-datasets 解析。
- **模型设置**：模型、系统提示词和以下设置，每个会话单独保存。新会话采用最近 5 个发送过文字的会话中用得最多的一套设置（以发送时的设置为准；只改设置、展开收起等不算），一样多时取最近用过的；还没有发送过时沿用上一次关闭的会话页面。设置中指定了默认提示词时用默认提示词。模型下拉框按厂商分组，列出已填写 API Key 的厂商的模型。其余参数一律不传，使用模型默认值。
  - Gemini：代码执行、Google 搜索、URL 上下文的开关；思考等级单独一个下拉框（模型默认的等级标有「（默认）」，不支持设置的模型不显示）；
  - DeepSeek：联网搜索、读链接的开关（官方文档只说明 `deepseek-flash` 支持）。
- **设置**（左下角，Ctrl+,）：模型api配置（顶部选择厂商，分别配置 API Key、API 地址、测试连接、模型列表）、网络环境（代理；测试出口 IP 和地区、能否连接各厂商）、系统提示词管理、外观（浅色/深色/跟随系统、字号、图表渲染）、数据（打开目录、导出/导入备份）。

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

- **获取**：在 [Releases](https://github.com/ZGZhang-1997/simple-ai-studio/releases) 下载 `Simple-AI-Studio-<版本>.zip`（Windows x64）；也可以按上面「开发」一节执行 `npm install` 和 `npm run dist`，在 `dist/` 中得到同样的压缩包。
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
3. 在 `src/shared/providers.ts` 的 `PROVIDERS` 中加入默认配置和界面文案；
4. 在 `src/renderer/src/components/Chat/ParamsPanel.tsx` 中加入该厂商的设置项。

图表渲染：识别规则在 `src/shared/diagrams.ts`；Mermaid、Vega-Lite 在界面中渲染（`src/renderer/src/lib/diagrams.ts`），其余在主进程的后台线程中渲染（`src/main/render/`），HTML 预览通过 `sas-preview://` 协议提供。

Gemini 出新模型时，在 `src/shared/providers.ts` 的 `THINKING` 中补充其思考等级和默认等级（接口不提供这些信息）；未补充的模型显示通用等级。
