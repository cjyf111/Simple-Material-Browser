# 代码签名与 SmartScreen

> 状态：待申请。仓库公开并跑通 CI 后，按本文操作。

## 为什么签名

- 用户双击安装包时，SmartScreen / UAC 会显示发布者名称，而不是“未知发布者”。
- 减少杀软误报；签名后文件被篡改会被系统识别。
- 注意：2024 年起 EV 证书也不再“即时”通过 SmartScreen，OV/EV 一样要先积累信誉；签名不能保证第一次下载完全不提示。

## 免费方案（开源项目）

### SignPath Foundation（推荐）

- 对公开的开源项目免费签名，证书发布者显示为 **SignPath Foundation**。
- 要求：公开仓库、OSI 认可许可证（MIT 可以）、构建由 CI 完成、项目活跃。
- 申请：<https://signpath.org/> → 提交项目仓库地址与用途 → 等待审核。
- 通过后：在 SignPath.io 创建 Organization → Project（绑定 GitHub 仓库）→ Signing Policy（如 `release-signing`）→ Artifact Configuration（上传的安装包 exe，配置需要签名的文件）→ 生成 API Token。

### Certum 开源证书（备选）

- 要求：GitHub 项目 ≥1000 star、至少一个 release、申请人中国籍。
- 证书发布者显示为 `Open Source Developer <你的名字>`。
- 适合项目起量之后；star 不够时先走 SignPath。

## 接入步骤（SignPath）

1. 仓库推到 GitHub，确认 `Build` workflow 能成功出安装包。
2. 申请 SignPath，拿到 Organization ID、Project slug、Signing Policy slug、Artifact Configuration slug。
3. 仓库 **Settings → Secrets and variables → Actions**：
   - Secret：`SIGNPATH_API_TOKEN`
   - Variables：`SIGNPATH_ORGANIZATION_ID`、`SIGNPATH_PROJECT_SLUG`、`SIGNPATH_SIGNING_POLICY_SLUG`、`SIGNPATH_ARTIFACT_CONFIGURATION_SLUG`
4. 把 `docs/signpath-workflow.yml.template` 复制为 `.github/workflows/sign.yml`，手动触发（workflow_dispatch）。
5. 第一次先只签一个测试包，确认签名后的安装包属性里“数字签名”显示 SignPath Foundation，再发正式版。

## 签名验证

```powershell
Get-AuthenticodeSignature .\简单的材质游览器-<版本>-Setup.exe | Format-List Status,SignerCertificate,TimeStamperCertificate
```

- `Status` 应为 `Valid`；`TimeStamperCertificate` 非空说明时间戳成功。
- 未签名时 `Status` 是 `NotSigned`；自签名是 `UnknownError` 且发布者不可信。

## 不在本仓库做的事

- 不保存任何证书私钥、token、密码；全部走 GitHub Secrets。
- 不做自签名分发（自签名只适合本机测试）。
