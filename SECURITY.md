# Security Policy

## Supported Versions

| Version | Supported |
| --- | --- |
| `0.2.x` | Yes |
| `< 0.2.0` | No |

## Security Model & Scope

本项目的本地 HTTP 工作台鉴权、Host/Origin 校验、工作区白名单、预览 CSP `sandbox` 隔离及已知风险边界完整记录在 [docs/security-model.md](docs/security-model.md)。

提交报告前请先确认问题是否属于该文档未涵盖的越界行为，或会破坏以下边界：

- 回环鉴权绕过（`mmd_token` / `Host` / `Origin`）
- 工作区目录穿越或白名单外文件读写
- 预览隔离破坏（如绕过 `sandbox` 读取工作台同源数据）
- 依赖或构建器命令注入

## Reporting a Vulnerability

**请勿在公开 Issue 中直接贴出可利用细节、真实 token 或个人本机路径。**

1. 优先通过 GitHub 仓库的 **Security Advisories（Private vulnerability reporting）** 私密提交漏洞说明与最小复现步骤。
2. 若无法使用私有通告，可先创建不包含利用细节的 Issue 请求维护者联系。
3. 维护者将在确认复现后评估严重程度并安排修复与致谢。
