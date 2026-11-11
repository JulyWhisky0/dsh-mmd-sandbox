# 安装

## 要求

- DeepSeek Harness（桌面版或 Web 版）
- Node.js ≥ 20
- Python 3（构建、校验、预览脚本需要）

## 安装到 profile

本插件以 DSH bundle 的形式加载。找到你的 DSH profile 目录（桌面版默认在用户目录的 `.dsh/profiles/<profile>`），编辑其中的 `package.json`：

```json
{
  "dependencies": {
    "dsh-mmd-sandbox": "file:/absolute/path/to/dsh-mmd-sandbox"
  },
  "dsh": {
    "profile": {
      "bundles": [
        "...",
        "dsh-mmd-sandbox"
      ]
    }
  }
}
```

然后在 profile 目录安装：

```bash
pnpm install --no-frozen-lockfile
```

重启 DSH 或刷新页面。会话页会出现「MMD 沙盒」标签，模型工具里会出现 `mmd_*`。

## 更新

```bash
cd /path/to/dsh-mmd-sandbox
git pull
```

然后回到 profile 目录重新 `pnpm install`，再重启 DSH。

## 卸载

1. 从 profile 的 `dependencies` 和 `dsh.profile.bundles` 里删掉 `dsh-mmd-sandbox`。
2. 在 profile 目录重新 `pnpm install`。
3. 重启 DSH。

项目数据在各自工作区的 `projects/` 下，卸载插件不会删除它们。

## 配置

插件默认不需要配置：

- **工作区**：来自会话 cwd。工具用 `exec.agent.cwd`，工作台列出当前 DSH 会话的工作区供选择。
- **Python**：依次尝试 `python3`、`python`、`py -3`。

需要固定时，在 `cordis.patch.yml` 的插件条目里加：

```yaml
- insert:
    - id: dsh-mmd-sandbox
      name: 'dsh-mmd-sandbox'
      config:
        root: /absolute/path/to/workspace
        python: /absolute/path/to/python
```
