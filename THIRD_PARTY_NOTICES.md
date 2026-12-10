# 第三方组件与数据来源

本项目（简单的材质游览器）在运行时使用以下第三方组件。发布二进制时请保留相应许可证文件。

## 运行库

- **Electron** — MIT 许可证。发布包内保留 `LICENSE.electron.txt`（electron-builder 自动带入）。
- **Chromium** — BSD-3-Clause 等多项许可证。发布包内保留 `LICENSES.chromium.html`（electron-builder 自动带入）。

## 内置前端库

- **Three.js r160** — MIT 许可证，Copyright 2010-2023 Three.js Authors。
  文件：`app/vendor/three.min.js`（文件内保留 `@license` 注释）。
  MIT 许可证文本：

  ```
  Permission is hereby granted, free of charge, to any person obtaining a copy
  of this software and associated documentation files (the "Software"), to deal
  in the Software without restriction, including without limitation the rights
  to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
  copies of the Software, and to permit persons to whom the Software is
  furnished to do so, subject to the following conditions:

  The above copyright notice and this permission notice shall be included in
  all copies or substantial portions of the Software.

  THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
  IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
  FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
  AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
  LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
  OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
  SOFTWARE.
  ```

- **缝合像素字体（Fusion Pixel Font）** — SIL Open Font License 1.1。
  文件：`app/fonts/fusion-pixel.woff2`，许可证原文见 `app/fonts/OFL.txt`。

## 生成数据（非第三方代码）

- `app/data.js`：物品/方块的中英文名、ID、版本范围表，由本项目根据 Mojang 公开的游戏数据整理生成；不含游戏代码或贴图。
- `app/pinyin.js`：上述名称的拼音映射，由本项目生成。
- `app/egg-colors.js`：从游戏贴图取样的颜色数值，由本项目生成；不含原始贴图。

## 运行时访问的外部服务（不随仓库分发）

- **Modrinth API**：下载 EMF / ETF 模组（下载后做 SHA-512 校验）。
- **红河素材站（honghemc.cn）**：可选的原版图标下载源，支持自定义镜像。
- **Wynem CEM 模板**（raw.githubusercontent.com / gh-proxy.com / cdn.jsdelivr.net / wynem.com）：CEM 模板数据。
- **Blockbench**：可选外部程序，不随本项目分发；集成时通过本机 CDP 端口 9334 注入模型。

## 素材说明

本仓库不包含 Mojang 的游戏贴图、截图或游戏文件。应用运行时从用户本机安装的 Minecraft 中读取贴图/模型，或在用户主动选择时从上述第三方站点下载图标到本机缓存；这些内容不随仓库分发。

## 免责声明

Minecraft 是 Mojang Synergies AB 的商标。本项目是第三方工具，与 Mojang / Microsoft 无关联，也未获其背书。
