# 排错

## 会话里没有「MMD 沙盒」标签

1. 确认 profile 的 `package.json` 里有 `dsh-mmd-sandbox`，并且加进了 `dsh.profile.bundles`。
2. 在 profile 目录重跑 `pnpm install --no-frozen-lockfile`。
3. 重启 DSH。只改文件不改清单时，宿主可能不会重新加载插件。

## 工作台里项目列表是空的

- 看左下角工作区下拉框选的是不是目标工作区。
- 项目必须在 `<workspace>/projects/<slug>/`。
- 该目录下要有 `project.json`。

## 构建失败：找不到 Python

插件自动探测 `python3`、`python`、`py -3`。装好 Python 3，并确保解释器在 PATH 里，然后重试。

## 构建报「规则会产出可见内容但匹配不到」

这是 SBK 生成器的内容级提示：规则里的触发串没有出现在开场白、状态栏或其他规则的输出里。检查：

- `[状态]` 块是否真的写进了开场白或人设的输出约定。
- `{{art:图名}}` 的图名是否与资产表一致，且场景规则里真的有匹配它的规则（构建不再自动生成，用 `mmd_asset action=rule` 生成候选）。

如果这条规则确实由模型在运行时产出触发串，可以给对应 sceneRules 项加注记：

```json
{
  "scriptName": "cm-arch",
  "findRegex": "/<档案变更>([\\s\\S]*?)<\\/档案变更>/",
  "replaceString": "@file:rules/cm-arch.html",
  "dynamicTrigger": "<档案变更>"
}
```

`dynamicTrigger` 只跳过这条规则自己的 dead-rule WARN；error、长度、语法、CSP、净化和预算检查都照常执行，产物字节也不变。注记值可以是字符串或字符串数组，空串非法，空数组等同未标注。只给确实由运行时触发的规则加：误标会掩盖真正永远不出现的规则，页面上仍然什么都没有。

## 内容库保存失败

- `schema_set` 报 schema 校验失败：按提示改字段类型、选项、引用或视图路径；未知顶层键也会报错。
- `record_put` 报未知字段：数据里只能出现 schema 定义过的字段；新增字段要先改 schema。
- 报 `ref` 不存在：先写被引用的 collection 记录，或检查目标 collection 的 id。
- 报 `primary` 数量：集合非空时必须恰好一条满足 `primary`；先在记录里补上主角/主项。
- `project.json` 的 `content` 必须声明 `schema`；只写 `file` / `templates` 的旧内容库会被拒绝。

## 资产保存失败

- 地址必须是 `http(s)://` 外链或 `data:image|audio|video/...`；`assets/…`、`file://`、盘符路径会被拒绝。
- 名字必须唯一。
- 无扩展名的 CDN 地址在添加时手动选类型，否则会落到「其他」。
- 外链失效时预览会空图或播放失败；交付前逐条打开确认。

## 预览提示「未知接口」

插件更新后，DSH 进程可能还缓存旧的 `server.mjs`，新的 `GET /mmd/api/project/<slug>/preview` 不在旧进程里。新版工作台会在 GET 失败时回退到 POST，仍能出预览；要使用缓存和新工具，刷新页面或重启 DSH。

## MMD 标签里没有输入框

这是预期行为：MMD 标签是整页工作台，普通 composer 被隐藏，和 dsh-context 的上下文页面一致。要聊天切回「对话」；审批与计划确认仍会显示。

## 技能在 `/` 菜单里找不到

输入框打 `/` 会分组显示「指令 / 技能 / 子智能体」。技能按名称过滤，例如 `/mmd`。插件注册的技能名是 `mmd-sandbox-dev`。
