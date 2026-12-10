# 安装与配置

## 环境要求

- **接入宿主（三选一，可并行使用）**：
  - **任意 MCP 客户端**（Claude Desktop、Cursor、Windsurf、Cline、Codex CLI 等，通过 `npx -y dsh-mmd-sandbox` 或 `mmd-sandbox-mcp` 启动零依赖 Stdio MCP Server）
  - **Antigravity（反重力）**（内置 MCP Server + 侧边栏可视化工作台 MCP App + `mmd-sandbox-dev` Skill）
  - **DeepSeek Harness（DSH）**（桌面版或 Web 版，`>=0.2.2-rc.1`，以 Cordis bundle 形式加载）
- **Node.js ≥ 20**（运行 `mmd_ui_test` 需要 **Node.js ≥ 22** 的全局 `WebSocket`）
- **Python 3**（自动探测 `py -3` / `python3` / `python`，供构建、校验与预览脚本使用）
- **Edge / Chrome / Chromium**（可选，仅 `mmd_ui_test` 需要；支持 Windows 系统/用户目录、macOS `/Applications`、Linux PATH/Snap/Flatpak 自动探测，也可用 `MMD_BROWSER_PATH` 指定可执行路径）

## 方式一：通用 MCP 客户端接入（Claude Desktop / Cursor / Windsurf 等）

`dsh-mmd-sandbox` 暴露标准 CLI 入口 `mmd-sandbox-mcp`（`lib/mcp.mjs`），无需安装 DSH 或第三方运行时依赖即可在任意支持 Stdio MCP 的客户端中使用全部 14 个工具（12 个核心开发工具 + `mmd_workbench` + `mmd_add_workspace`）与本地回环浏览器工作台：

```json
{
  "mcpServers": {
    "mmd-sandbox": {
      "command": "npx",
      "args": ["-y", "dsh-mmd-sandbox", "--root", "/path/to/workspace"]
    }
  }
}
```

也可在克隆仓库后直接指向本地入口：

```json
{
  "mcpServers": {
    "mmd-sandbox": {
      "command": "node",
      "args": ["/path/to/dsh-mmd-sandbox/lib/mcp.mjs", "--root", "/path/to/workspace"]
    }
  }
}
```

启动参数：

- `--root /path/to/workspace`（或环境变量 `MMD_ROOT`）：默认工作区根目录（包含 `projects/`）；所有 MCP 工具调用时也支持传 `root` 参数临时切换工作区。
- `--port <port>`：可选，指定本地回环工作台 HTTP 端口（默认随机空闲端口，仅绑定 `127.0.0.1`）。

## 方式二：安装到 Antigravity（反重力）

本插件内置零依赖 Stdio MCP Server（`lib/mcp.mjs`）、SEP-1865 侧边栏可视化工作台（`lib/mcp-app.mjs`）与 `mmd-sandbox-dev` Skill，一键安装命令：

```bash
npm run install:antigravity -- --root /path/to/workspace
```

可选参数：

- `--root /path/to/workspace`：指定默认工作区根目录（写入插件 `mcp_config.json` 的 `MMD_ROOT`，省略时取当前工作目录）
- `--target /path/to/plugin`：指定插件安装目录（默认安装到 `~/.gemini/config/plugins/mmd-sandbox`）

安装完成后，在 Antigravity 的插件管理页启用 `mmd-sandbox` 或刷新 MCP Server，即可在左侧栏「MMD 沙盒」或右侧面板 `+` 菜单「MMD 工作台」直接打开可视化工作台。所有 MCP 工具同样支持传入可选 `root` 参数切换工作区。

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

## 方式三：安装到 DeepSeek Harness（DSH Profile）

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

### 更新与卸载（DSH）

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

### 可选配置（DSH）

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
