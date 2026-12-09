# Zotero SI Auto-Attach — 论文正文与支撑文献全自动抓取、拼接与远程兜底插件

<p align="center">
  <img src="content/icons/favicon.svg" width="96" height="96" alt="SI Auto-Attach Logo">
</p>

<p align="center">
  <b>一站式解决论文 Supporting Information (SI) 难抓、格式杂、无权限下不到、AI 对话读不全的 Zotero 插件</b><br>
  正文 + SI 双 PDF 自动归档 · Word (.docx/.doc) 静默转 PDF · AI 对话一键拼接 · 校外无权限远程兜底 · 阅读器新标签页对照
</p>

<p align="center">
  <a href="https://github.com/wxs0625/zotero-si-auto-attach/releases"><img src="https://img.shields.io/github/v/release/wxs0625/zotero-si-auto-attach?color=blue&label=Release" alt="Release"></a>
  <a href="https://www.zotero.org"><img src="https://img.shields.io/badge/Zotero-7%20%7C%208%20%7C%209%20%7C%2010-red" alt="Zotero Version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-green.svg" alt="License"></a>
  <img src="https://img.shields.io/badge/Zero%20Dependency-No%20Node.js%20Required-brightgreen" alt="Zero Dependency">
</p>

---

## 💡 为什么开发这个插件？

在使用 Zotero + Zotero Connector 阅读与管理化学、材料、生物等实验学科文献时，存在四个高频痛点：

1. **只抓正文，抓不到支撑文献 (SI)**：官方转换器普遍不抓取或默认跳过 Supporting Information，每次都要回到网页端手动翻找、下载、重命名再拖入 Zotero。
2. **Word 格式 SI 无法阅读批注**：部分期刊（如 *Angew. Chem.*、*Adv. Mater.* 等）作者仅提供 `.docx` / `.doc` 版 SI，Zotero 既不能预览也不能高亮划线。
3. **校外/无权限网络下不到正文**：身处无机构订阅权限的网络时，浏览器弹窗只能抓到开源的 SI，甚至正文和 SI 都下载失败（401/403/付费墙）。
4. **AI 对话读不全支撑材料**：使用 **Zotero GPT**、**Garden** 等 AI 插件或大模型读论文时，默认往往只读取 `Full Text PDF`，导致合成步骤、表征图谱等关键 SI 内容全部缺失。

**Zotero SI Auto-Attach** 将上述流程全链路打通，做到**浏览器点击一次抓取，Zotero 内直接得到可用、可批注、可给 AI 完整读取的文献库**。

---

## ✨ 核心功能一览

### 1. 网页一键双 PDF 抓取 & 主流出版商全覆盖
- 在浏览器点击 Zotero Connector 保存论文时，自动同步抓取 **正文 `Full Text PDF`** 与 **独立 `Supporting Information PDF`**。
- 深度适配 8 大主流科研出版商与全子域（支持在设置中逐个开关）：
  - **Wiley Online Library**（*Angew. Chem.*、*Adv. Mater.*、*Adv. Funct. Mater.*、*Adv. Energy Mater.* 等，含 `advanced.onlinelibrary.wiley.com` 等子域与动态 `/doi/suppl/` 接口）
  - **ACS Publications**（*JACS*、*ACS Energy Lett.*、*Nano Lett.* 等，兼容 Silverchair 与 Atypon 双架构）
  - **Nature Portfolio**（*Nature*、*Nat. Mater.*、*Nat. Energy*、*Nat. Commun.* 等）
  - **ScienceDirect / Elsevier**（*Joule*、*Chem*、*Matter* 等，支持公开 PII CDN 直连）
  - **Cell Press** / **RSC Publishing** / **Springer Link** / **Science (AAAS)**
- **智能杂项过滤**：自动跳过 `Peer Review File`、`Reporting Summary`、视频（`.mp4`）、表格（`.xlsx`）、晶体文件（`.cif`）以及 ScienceDirect 中重复的 `Article plus supplemental information` 合并文件。
- **纯净无 Snapshot**：可选在保存时自动禁用网页快照，保持附件列表清爽。

### 2. Word (.docx / .doc) 静默转 PDF & 红标预览
- **零外部依赖**：本地前置微服务端直接运行在 Zotero 进程内部（`127.0.0.1:23120`），**无需安装 Node.js**，开箱即用。
- **高保真静默转换**：遇到 Word 格式 SI 时，后台自动调用本机已安装的 **Microsoft Word**、**WPS Office** 或 **LibreOffice** 静默导出为矢量 PDF，自动清理临时 Word 附件。
- **浏览器弹窗前置红标**：支持在 Edge / Chrome 保存弹窗中提前识别转换并直接展示红色 PDF 图标。

### 3. 正文与支撑文献无损拼接（AI 对话增强）
- 基于 Zotero 原生 PDF 引擎（`PDFAssembler`）实现**零外部依赖的无损 PDF 拼接**，自动注入 **`Supporting Information` 书签**并防止重复拼接。
- **支持抓取/补抓后自动拼接**（也可随时右键选中单篇或多篇文献点击 **「拼接正文与支撑文献 PDF」**），提供 3 种保留模式：
  1. **生成独立合并附件 `Full Text + SI PDF`**（同时保留原正文与原 SI）；
  2. **直接追加到 `Full Text PDF` 末尾（同时保留独立 SI）** —— *最推荐给 Zotero GPT 等默认读主 PDF 的 AI 插件，自动刷新全文索引与已打开的阅读器标签页*；
  3. **仅保留合并后的单个 `Full Text PDF`**（合并后自动删除独立 SI）。

### 4. 无权限时远程服务兜底下载（付费墙穿透）
- 当处于无校园网/数据库订阅权限的网络时，可对接你自建的远程代理/服务器接口（如部署在校内实验室主机上的下载服务）：
  - **浏览器弹窗直出**：在无权限网页点击 Zotero Connector 时，自动识别付费墙并经由本地代理向远程服务拉取，**保存弹窗直接同时呈现 `Full Text PDF` 与 `Supporting Information PDF`**；
  - **后台兜底补全**：若保存后发现缺失正文或 SI，后台自动触发远程补抓并在完成后自动触发拼接；
  - **右键批量补抓联动**：库内旧文献补抓无权限时自动走远程接口兜底。

### 5. 存量文献一键「批量补抓」& Cloudflare 穿透
- 选中文献库中的历史文献右键 → **「补抓支撑文献 PDF」**，支持 **3 路并发**、实时下载百分比进度与**一键点击取消**。
- **防卡死设计**：内置 30 秒断流超时检测、毫秒级正则解析（大快照不卡顿 UI）、Word 转换串行锁与超时强杀。
- **智能验证穿透**：自动为各出版商注册纯净 Firefox UA，优先读本地快照；遇到 Cloudflare 验证时，先静默尝试，必要时弹出 Zotero 内置小窗——**点击勾选通过后自动关闭窗口并继续批量下载**。

### 6. 阅读器切换版本默认新标签页打开
- 接管 PDF 阅读器右上角 **「共 N 个版本」** 切换按钮（同时兼容 Ethereal Style 与原生阅读器）：
  - **左键点击**：直接在**右侧新标签页**打开目标 PDF（如 `Supporting Information PDF`），**保留当前正文 PDF 不关闭**，对照阅读极度丝滑；
  - **`Shift` + 左键**：保留原替换当前标签页行为。

### 7. 官方翻译器库自愈与三级容错
- 自动检测并从 Zotero `omni.ja` 补齐缺失的官方底层翻译器，并内置 **主委托翻译器 → Embedded Metadata → 页面 Meta 直存** 三级容错回退，彻底杜绝保存失败退化为普通网页快照。

---

## 🚀 安装与配置

### 1. 安装 Zotero 插件
1. 前往 [Releases](https://github.com/wxs0625/zotero-si-auto-attach/releases) 下载最新的 `zotero-si-auto-attach-x.x.x.xpi`。
2. 打开 Zotero 桌面端 → **工具 (Tools)** → **插件 (Add-ons)** → 右上角 ⚙️ → **Install Plugin From File...** → 选择下载的 `.xpi` 文件。
3. 重启 Zotero。

### 2. 同步浏览器转换器
1. 右键浏览器（Edge / Chrome / Firefox）工具栏中的 **Zotero Connector** 图标 → **扩展选项 (Extension Options)**。
2. 进入 **Advanced (高级)** → 点击 **Update Translators（更新转换器）** 或 **Reset Translators（重置转换器）**。
3. 刷新论文详情页，点击 Zotero 保存按钮即可体验！

---

## ⚙️ 首选项设置说明

打开 **编辑 (Edit)** → **设置 (Preferences)** → **支撑文献抓取**：

| 设置分组 | 主要配置项 |
| :--- | :--- |
| **核心功能** | 插件总开关、自动抓 SI 开关、禁用网页快照、过滤非支撑材料、**切换 PDF 版本默认新标签页打开** |
| **正文与支撑文献 PDF 拼接** | 抓取/补抓后自动拼接开关、3 种拼接保留方式（独立合并 / 追加到主 PDF 并保留 SI / 仅保留合并主 PDF） |
| **远程兜底下载服务** | 无权限自动调用开关、缺正文时补全正文开关、浏览器保存后后台兜底开关、服务端地址、可选 Bearer Token / X-API-Key、**一键测试连接** |
| **Word (.docx/.doc) 转 PDF** | Word 自动静默转 PDF 开关、Edge 保存弹窗前置红标预览开关、本地服务端口（默认 `23120`） |
| **出版商独立开关** | Wiley、ACS、RSC、Nature、Springer、ScienceDirect、Cell Press、Science 独立开关 |
| **状态与维护** | 实时显示翻译器库数量与内置服务状态，支持一键刷新转换器与清空缓存 |

---

## 🌐 远程兜底下载服务接口规范（自建服务端对接）

开启 **「远程兜底下载服务」** 后，插件会向配置的接口（例如 `http://your-server:8010/api/v1/fetch`；若仅填主机与端口会自动补全为 `/api/v1/fetch`）发送请求。

### 1. 请求协议
- **Method**：`POST`
- **Headers**：
  - `Content-Type: application/json`
  - `Authorization: Bearer <你的密钥>` 与 `X-API-Key: <你的密钥>`（配置密钥时自动附带）
- **Request JSON Body**：
  ```json
  {
    "doi": "10.1021/acsenergylett.6c01517",
    "url": "https://pubs.acs.org/aelccp/article-abstract/11/8/5774/5232173/...",
    "title": "Multidentate Fullerene Boosts the Thermal Stability of Perovskite Solar Cells",
    "publicationTitle": "ACS Energy Letters",
    "publisher": "acs",
    "needFullText": true,
    "needSi": true,
    "candidateSiUrls": []
  }
  ```

### 2. 服务端响应格式（支持 JSON 或直接二进制流）

#### 方式 A：返回 JSON（推荐，可单次同时返回正文与多个 SI）
```json
{
  "ok": true,
  "fullText": {
    "url": "/files/main.pdf",
    "base64": null,
    "ext": "pdf",
    "title": "Full Text PDF"
  },
  "si": [
    {
      "url": "/files/si.pdf",
      "base64": null,
      "ext": "pdf",
      "title": "Supporting Information PDF"
    }
  ]
}
```
> - `url` 支持相对路径（客户端自动按服务端 Origin 解析并携带鉴权 Header 下载）；
> - 兼容简写字段：`fullTextUrl`、`fullTextBase64`、`siUrl`、`siUrls`、`siBase64`；
> - 若服务端返回 `.docx` / `.doc`，Zotero 客户端下载后会自动在本地静默转为 PDF。

#### 方式 B：直接返回 PDF / Word 二进制流
- `Content-Type: application/pdf`（或以 `%PDF-` / `PK` 开头的二进制字节流），可选响应头 `X-Attachment-Type: fulltext` 或 `si`。

### 3. 健康检查接口（供设置页「测试服务连接」调用）
- `GET /api/v1/health`（或 `/health`、`/ping`），返回任意 `HTTP 200` 即可。

### 4. Python FastAPI 最小服务端脚手架
```python
from fastapi import FastAPI, Header
from pydantic import BaseModel
from typing import List, Optional

app = FastAPI(title="Zotero SI Remote Fallback Server")

class FetchRequest(BaseModel):
    doi: str = ""
    url: str = ""
    title: str = ""
    publicationTitle: str = ""
    publisher: str = ""
    needFullText: bool = False
    needSi: bool = True
    candidateSiUrls: List[str] = []

@app.get("/api/v1/health")
async def health():
    return {"ok": True, "service": "si-auto-attach-server"}

@app.post("/api/v1/fetch")
async def fetch_paper(req: FetchRequest, x_api_key: Optional[str] = Header(default=None)):
    # 在具备校园网/订阅权限的环境中根据 req.doi / req.url 下载正文与 SI，
    # 通过静态文件 URL 或 base64 返回给客户端
    return {"ok": True, "fullText": None, "si": []}
```

---

## 🛠️ 常见问题

- **Q: 在没有安装 Node.js 的电脑上可以使用吗？**
  - **A: 完全可以。** 本地转换与远程代理微服务端由 Zotero 内置 `httpd.sys.mjs` 原生承载，真正做到零外部运行环境依赖。
- **Q: Word 格式转 PDF 需要电脑安装什么？**
  - **A:** 安装了 **Microsoft Word**、**WPS Office** 或 **LibreOffice** 中的任意一款即可自动静默转换。
- **Q: 拼接后的 PDF 会重复叠加同一份 SI 吗？**
  - **A:** 不会。插件会在合并 PDF 写入元信息与 `Supporting Information [SI-Auto-Attach]` 书签标记，再次触发拼接时会自动识别跳过；同时对并发保存的重复 SI 做了标题与文件指纹双重去重。
- **Q: 某篇冷门期刊或新版网页抓不到 SI 怎么办？**
  - **A:** 请先确认该论文本身确实附带支撑材料；如需新增期刊或改版网页适配，欢迎在 [Issues](https://github.com/wxs0625/zotero-si-auto-attach/issues) 提交文章链接！

---

## 📄 开源许可

本项目遵循 [MIT License](LICENSE)。欢迎 Star ⭐、提交 Issue 或 Pull Request！
