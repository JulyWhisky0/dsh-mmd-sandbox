# 安装与配置

## 环境要求

- **DeepSeek Harness**（桌面版或 Web 版，`>=0.2.2-rc.1`）
- **Node.js ≥ 20**（运行 `mmd_ui_test` 需要 **Node.js ≥ 22** 的全局 `WebSocket`）
- **Python 3**（自动探测 `py -3` / `python3` / `python`，供构建、校验与预览脚本使用）
- **Edge / Chrome / Chromium**（可选，仅 `mmd_ui_test` 需要；可用 `MMD_BROWSER_PATH` 指定可执行路径）

## 安装到 DSH Profile

插件以 DSH bundle 形式加载。找到你的 DSH profile 目录（桌面版默认在用户目录 `.dsh/profiles/<profile>`），编辑其 `package.json`：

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

在 profile 目录安装依赖：

```bash
pnpm install --no-frozen-lockfile
```

重启 DSH 后，会话页顶部会出现「MMD 沙盒」标签，左侧栏会出现对应入口，模型工具中会注册 `mmd_*` 系列工具，`/` 技能菜单中会出现 `mmd-sandbox-dev`。

> 插件在宿主启动时加载，修改插件源码后需重启 DSH 生效，仅刷新页面不会重载后端代码。

## 更新与卸载

**更新：**

```bash
cd /path/to/dsh-mmd-sandbox
git pull
```

回到 profile 目录重新运行 `pnpm install`，再重启 DSH。

**卸载：**

1. 从 profile `package.json` 的 `dependencies` 和 `dsh.profile.bundles` 中移除 `dsh-mmd-sandbox`。
2. 在 profile 目录重新运行 `pnpm install`。
3. 重启 DSH。

角色卡项目保存在各自工作区的 `projects/` 下，卸载插件不会删除项目数据。

## 可选配置

默认无需配置：工作区自动来自当前会话 `cwd`，Python 自动探测。如需固定工作区或允许特定回环别名 Host，可在 `cordis.patch.yml` 的插件条目中添加 `config`：

```yaml
- insert:
    - id: dsh-mmd-sandbox
      name: 'dsh-mmd-sandbox'
      config:
        root: /absolute/path/to/workspace
        # baseUrl: http://127.0.0.1:PORT
        # allowedHosts: []
```

## 安装到 Antigravity（反重力）

本插件同样提供零依赖的 Stdio MCP Server（`lib/mcp.mjs`）与侧边栏 MCP App 工作台（`lib/mcp-app.mjs`），可在保留 DSH 兼容的同时直接安装为 Antigravity 插件：

```bash
npm run install:antigravity
```

可选参数：

- `--root /path/to/workspace`：指定默认工作区根目录（写入插件 `mcp_config.json` 的 `MMD_ROOT`，省略时取当前工作目录）
- `--target /path/to/plugin`：指定插件安装目录（默认安装到 `~/.gemini/config/plugins/mmd-sandbox`）

安装完成后，在 Antigravity 的自定义插件页启用 `mmd-sandbox` 或刷新 MCP Server，即可在左侧栏「MMD 沙盒」或右侧面板 `+` 菜单「MMD 工作台」直接打开可视化工作台。所有 MCP 工具同样支持传入可选 `root` 参数切换工作区。

如不运行安装脚本，也可以手动在 `~/.gemini/config/plugins/mmd-sandbox/mcp_config.json` 中配置：

```json
{
  "mcpServers": {
    "workbench": {
      "command": "node",
      "args": ["/path/to/dsh-mmd-sandbox/lib/mcp.mjs"],
      "env": {
        "MMD_ROOT": "/path/to/workspace"
      }
    }
  }
}
```
