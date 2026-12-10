# 简单的材质游览器

一个 Minecraft 材质包 / 模型查看与编辑工具：浏览物品和方块图标、对照材质包替换效果、导出模型、打包资源包。

> **非官方工具**：Minecraft 是 Mojang Synergies AB 的商标；本项目与 Mojang / Microsoft 无关联，也未获其背书。使用本工具需自备正版游戏。

## 功能

- 按版本浏览物品 / 方块 / 生物 / 穿戴装备
- 原版与材质包贴图对照预览
- 等轴测方块/物品图标渲染（Three.js）
- 标题画面动态全景背景（从本机已安装版本实时读取，仓库与安装包不含游戏素材）
- 导出模型到 Blockbench，编辑后写回材质包
- 新建材质包、打包成 zip、安装到游戏
- 可选安装 EMF / ETF 前置模组（Modrinth 下载，SHA-512 校验）

## 截图

> 截图中的游戏贴图来自用户本机游戏，仓库不包含任何 Mojang 贴图或游戏文件。

<!-- 可放一张由本工具渲染、不含可识别游戏素材的界面截图 -->

## 下载

<!-- 发布页 / 网盘链接；建议同时提供 SHA-256 -->

## 素材与隐私

- 软件从你本机的游戏文件中读取贴图与全景，仅在本机显示与缓存，不会上传。
- 仓库和安装包不包含任何 Mojang 贴图或游戏文件；截图中的游戏画面来自本机。
- Minecraft 是 Microsoft/Mojang 的商标；本项目非官方，也未获其背书。

## 从源码构建

要求：Node.js 22+、Windows 10/11。

```bash
npm ci
npm run build        # electron-builder 出 NSIS 安装包到 ../dist
```

> 首次构建需要联网下载 Electron 与 winCodeSign；非管理员环境若遇到 winCodeSign 符号链接失败，启用 Windows 开发者模式后重试，或参见 electron-builder 文档。

## 目录结构

```
main.js            主进程
preload.js         contextBridge 暴露的 IPC
app/               渲染进程（index.html / app.js / style.css / data.js）
app/fonts/         缝合像素字体（OFL 1.1）
app/vendor/        Three.js（MIT）
build/             electron-builder 图标与 NSIS 脚本
```

## 数据与隐私

- 设置和缓存只保存在本机（默认在软件目录的 `数据\`）。
- 不会上传任何数据；没有遥测。
- “扫描所有游戏版本”会读取本机固定盘中的游戏目录（跳过系统目录），仅在本机使用。
- 可选功能会访问：Modrinth API（模组下载）、红河素材站（图标）、Wynem 模板（CEM）、Blockbench 本地端口。详见 `THIRD_PARTY_NOTICES.md`。

## 许可证

MIT，见 `LICENSE`。第三方组件许可见 `THIRD_PARTY_NOTICES.md`。
