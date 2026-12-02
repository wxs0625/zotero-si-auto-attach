# Zotero SI Auto-Attach (支撑文献自动抓取)

<p align="center">
  <img src="content/icons/favicon.svg" width="96" height="96" alt="SI Auto-Attach Logo">
</p>

<p align="center">
  <b>一键自动抓取学术论文正文与独立支撑材料 (Supporting Information) PDF</b><br>
  支持 Word (.docx / .doc) 静默转 PDF、浏览器弹窗红标 PDF 预览、禁用网页快照、各大主流出版商按需开关。
</p>

<p align="center">
  <a href="https://github.com/wxs0625/zotero-si-auto-attach/releases"><img src="https://img.shields.io/github/v/release/wxs0625/zotero-si-auto-attach?color=blue&label=Release" alt="Release"></a>
  <a href="https://www.zotero.org"><img src="https://img.shields.io/badge/Zotero-7%20%7C%208%20%7C%209%20%7C%2010-red" alt="Zotero Version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-green.svg" alt="License"></a>
</p>

---

## 💡 为什么需要这个插件？

官方 Zotero Connector 在抓取论文时存在两个常见痛点：
1. **抓不到支撑文献**：多数出版社（如 Wiley、ACS 等）的官方转换器中未编写抓取 Supporting Information 的逻辑，或者默认关闭了该开关；
2. **格式杂乱与缺失**：部分期刊（如 *Angewandte Chemie*、*Adv. Mater.* 的 Early View）作者仅上传了 Word 格式（`.docx` / `.doc`）的支撑材料，导致在浏览器中被当成未知附件或直接被跳过，无法作为标准 PDF 保存在条目下。

**SI Auto-Attach** 专为解决此问题而生，让你在浏览器中点击一次 Zotero 抓取按钮，即可同时获得 **正文 `Full Text PDF`** 和 **支撑材料 `Supporting Information PDF`** 两个独立的红标 PDF 附件！

---

## ✨ 核心特性

- 📄 **双 PDF 独立架构**：正文 PDF 与支撑文献 PDF 分离保存，绝不强制拼接或合并文件，阅读、批注更清爽。
- ⚡ **零外部环境依赖**：内置轻量本地服务直接运行在 Zotero 进程内部，**无需在电脑上安装 Node.js**，开箱即用。
- 📝 **Word (.docx / .doc) 自动静默转 PDF**：
  - 当出版社仅提供 Word 格式支撑文献时，插件会在后台自动调用本机已安装的 **Microsoft Word**、**WPS Office** 或 **LibreOffice** 静默导出为高保真矢量 PDF（保留全部化学结构式、图谱与公式排版）。
  - 转换完成后自动删除临时 Word 附件，条目下仅保留清爽的 PDF。
- 🔴 **浏览器弹窗红标 PDF 预览**：前置服务让 Edge / Chrome 浏览器在点击抓取弹窗时即刻识别为标准 PDF，直接呈现红色 PDF 图标。
- 🧹 **纯净无 Snapshot**：支持抓取文献时自动跳过网页 Snapshot（网页快照），让附件列表只保留有价值的 PDF 文件（与 Zotero 常规设置保持同步）。
- 🎯 **智能杂项过滤**：自动过滤 `Peer Review File`（同行评议记录）、`Reporting Summary`（实验报告说明）、视频/表格以及 ScienceDirect 中包含正文的重复合并文件。
- 🌐 **主流出版商全面支持 & 独立开关**：
  - **Wiley Online Library**（*Angew. Chem.*、*Adv. Mater.*、*Adv. Funct. Mater.*、*Adv. Energy Mater.* 等）
  - **ACS Publications**（*JACS*、*ACS Energy Lett.*、*Nano Lett.* 等）
  - **RSC Publishing**（*Energy Environ. Sci.*、*Chem. Sci.* 等）
  - **Nature Portfolio**（*Nature*、*Nat. Mater.*、*Nat. Photon.*、*Nat. Commun.* 等）
  - **Springer Link**
  - **ScienceDirect / Elsevier**（*Joule*、*Chem*、*Matter* 等）
  - **Cell Press**
  - **Science / AAAS**
- 🖱️ **便捷菜单与历史补抓**：
  - **补抓支撑文献 PDF**：选中文献库中以往保存的老文献，右键即可自动通过网页解析为其补抓 Supporting Information PDF。
  - **将 Word 支撑文献转为 PDF**：支持对已有条目下的 Word 附件手动触发一键转 PDF。

---

## 🚀 安装与使用

### 1. 安装 Zotero 插件
1. 前往 [Releases](https://github.com/wxs0625/zotero-si-auto-attach/releases) 页面，下载最新的 `zotero-si-auto-attach-x.x.x.xpi` 文件。
2. 打开 Zotero 桌面端，点击顶部菜单栏 **工具 (Tools)** → **插件 (Add-ons)**。
3. 点击右上角齿轮图标 ⚙️ → **Install Plugin From File...（从文件安装插件）**，选中下载的 `.xpi` 文件并确认安装。
4. 重启 Zotero。

### 2. 同步浏览器转换器
1. 打开浏览器（Edge、Chrome、Firefox 等）。
2. 右键浏览器地址栏旁的 **Zotero Connector** 图标 → **扩展选项 (Extension Options)**。
3. 切换到 **Advanced (高级)** 标签页，点击 **Reset Translators (重置转换器)**。
4. 回到论文网页刷新页面，点击抓取按钮即可！

---

## ⚙️ 选项配置

在 Zotero 菜单中打开 **编辑 (Edit)** → **设置 (Preferences)** → **支撑文献抓取 (SI Auto-Attach)**：

| 配置模块 | 功能描述 |
| :--- | :--- |
| **核心功能** | 插件启用总开关、独立支撑文献抓取、禁用保存 Snapshot 网页快照、杂项文件过滤 |
| **Word 转 PDF** | 自动将 .docx/.doc 支撑文献静默转为 PDF 开关、浏览器前置红标预览开关、端口设置 |
| **支持的出版商** | 8 大主流出版社独立开关，取消勾选即刻回退至官方默认抓取逻辑 |
| **状态与维护** | 实时检测当前转换器状态、内置前置服务状态，提供一键刷新与缓存清空按钮 |

---

## 🛠️ 常见问题

- **Q: 在没有安装 Node.js 的电脑上可以使用吗？**
  - **A: 完全可以！** 本插件的前置服务由 Zotero 进程原生承载，无需安装任何 Node.js 环境。
- **Q: Word 格式转 PDF 需要电脑安装什么？**
  - **A:** 只要电脑上装有 **Microsoft Word**、**WPS Office** 或 **LibreOffice** 之一即可自动静默完成转换。
- **Q: 为什么某篇文献还是只抓到了正文？**
  - **A:** 请确认该论文本身是否包含支撑材料（部分简讯或综述可能没有 SI）；若是新增改版期刊网页，欢迎在 [Issues](https://github.com/wxs0625/zotero-si-auto-attach/issues) 提交文章链接，我们会迅速跟进适配！

---

## 📄 开源许可

本项目遵循 [MIT License](LICENSE)。欢迎提交 Issue 或 Pull Request！
