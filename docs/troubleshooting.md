# 排错

## 会话里没有「MMD 沙盒」标签

1. 确认 profile 的 `package.json` 里有 `dsh-mmd-sandbox`，并且加进了 `dsh.profile.bundles`。
2. 在 profile 目录重跑 `pnpm install --no-frozen-lockfile`。
3. 重启 DSH。只改文件不改清单时，宿主可能不会重新加载插件。

## 宿主升级后 mmd_* 工具全部消失

- 旧版插件用过宿主的 `defineTool` 紧凑 DSL；新宿主在注册阶段收紧参数 schema，任一工具抛错会让整个 `apply` 中断，Cordis 回收已注册的 web 路由、工具和技能，所以标签可能还在、`mmd_*` 却一个都没有。
- 现在工具层只走稳定的 `ctx.tools.register` + 标准 JSON Schema，参数在插件内编译并本地校验，package.json 不再声明 `@deepseek-ai/dsh-tools`。DSH 小版本升级一般只需重启，不用改工具层。
- 若仍然消失：确认 profile 链接到当前仓库，重启 DSH（`engine` / `tools` 不热加载），再看插件加载日志。
- 0.8.0 还修了一个 PTC 输出兼容问题：DSH 0.2.2-rc.3 的 PTC 绑定要求工具结果是 lossless JSON，未配置 `expectedMatches` 的规则曾以 `undefined` 自有属性出现在 `mmd_project action=rules|rule` 的返回值里，报 `tool "mmd_project" returned invalid output: value is not lossless JSON`。0.8.0 改为有值才输出该字段，并在工具边界统一剔除 `undefined`；升级后重启即可，无需改卡。

## 工作台里项目列表是空的

- 看左下角工作区下拉框选的是不是目标工作区。
- 项目必须在 `<workspace>/projects/<slug>/`。
- 该目录下要有 `project.json`。

## 构建失败：找不到 Python

插件自动探测 `python3`、`python`、`py -3`。装好 Python 3，并确保解释器在 PATH 里，然后重试。

## 构建失败怎么读 problems

先看返回的 `problems`，不要只数 `errorMessages`。每项有 `level`、`origin`、`code`、`message`，部分带 `rule` / `line`：

- `origin=rules` + `code=rule-script-syntax`：某条规则的脚本语法错误，按 `rule` 和 `line` 定位；构建器日志里的 `ERROR` 行现在会被解析，不再静默。构建会先跑完以保留 dead-rule 等警告，然后恢复旧产物；`.mmd/build.log` 与失败 `.mmd/build.json` 是这次尝试的记录。
- `origin=rules` + `code=rule-dead`：规则会产出可见内容但匹配不到；确属运行时触发就给 sceneRules 加 `dynamicTrigger`。
- `origin=assets` + `code=asset-json-invalid`：`src/artwork.json` 解析失败，构建已停止、旧产物未覆盖；先修 JSON。
- `origin=assets` + `code=asset-problem` / `origin=content` + `code=content-problem` / `origin=schema` + `code=content-schema`：资产组、内容数据或 schema 非法。
- `origin=sbk` / `build`：构建器、装配或产物级错误；`build-problem` 的 message 若写「构建器报告 N 条错误（见 build.log）」，看 `.mmd/build.log`。
- `mmd_check build=true` 失败时另有 `code=build-failed`（`origin=build`），并合并构建器 `problems`；成功才记 `build` 的 ok。

按 `origin + code` 分支比匹配中文文案稳定；旧版 `errorMessages` / `warningMessages` 仍保留，便于兼容。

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
- `record_list` 报未知 collection / 字段：先 `schema_get` 或 `summary` 对字段名；`offset` 必须是非负整数，`limit` 是 1..200，`order` 只接受 asc / desc。
- `singleton_patch` 报 pointer / op 错误：`pointer`（RFC 6901，以 `/` 开头）与 `patch` 二选一，`op` 只能跟 `pointer` 一起用；父路径不存在、数组下标越界、`~` 后不是 0/1 都会拒绝。根路径只能替换为对象。
- `dryRun` 返回 `wouldChange:false`：表示归一化后的结果与当前值相同；它仍会跑完整校验。真写与 dry run 走同一条路径。
- 报 `ref` 不存在：先写被引用的 collection 记录，或检查目标 collection 的 id。
- 报 `primary` 数量：集合非空时必须恰好一条满足 `primary`；先在记录里补上主角/主项。
- `project.json` 的 `content` 必须声明 `schema`；只写 `file` / `templates` 的旧内容库会被拒绝。
- 工作台保存时提示「引用了资产表里没有的…」：asset 字段里以 `@` 开头的名字必须在当前项目 `src/artwork.json` 的 `items` 里；先补资产、改名字，或把手填 URL 改成完整 http(s) 地址。保存已被阻止，磁盘上的 `content.json` 未变。

## 资产保存失败

- 地址必须是 `http(s)://` 外链或 `data:image|audio|video/...`；`assets/…`、`file://`、盘符路径会被拒绝。
- 名字必须唯一。
- `tags` 必须是字符串数组，每项 trim 后非空；重复项会自动去重，空数组等同省略。
- 显式资产组保存失败：`key` 全表唯一且非空、`items` 非空并引用已有资产、组内不重复、`default` 必须在组内；错误会聚合列出组 key 与资产名。
- 无扩展名的 CDN 地址在添加时手动选类型，否则会落到「其他」。
- 外链失效时预览会空图或播放失败；交付前逐条打开确认。

## 规则试跑报错

`mmd_project action=test_rule` 只读，不改产物。常见错误：

- 规则不存在：`name` 用 `mmd_project action=rules` 里的 `scriptName`，不是数组下标。
- 正则表达式无效：`findRegex` 走构建器同一套解析；slash 形态要闭合，裸字面量会被转义，括号/方括号要成对。
- text 类型或长度：必须是字符串，最长 100000 字符。
- 结果被截断：`matchesTruncated` 表示匹配超过 20 条，`replacedTruncated` 表示替换结果超过 20000 字符；`matchCount` 仍是全量。

## 构建后 src/sbk 少了模块

这是按 `assets` 装配的结果：成功构建会删除本次没有打包的 `.js`，只保留 bundled、`base.css`、`协议说明.md` 与自定义文件。把需要的模块名加回 `sbk.config.json` 的 `assets` 再构建，插件会自动补文件；构建失败不会裁剪。改了 `assets` 或升级插件后，先跑一次 `mmd_build` 再看 `runtime.restored` / `runtime.pruned`。

## 预览提示「未知接口」

插件更新后，DSH 进程可能还缓存旧的 `server.mjs`，新的 `GET /mmd/api/project/<slug>/preview` 不在旧进程里。新版工作台会在 GET 失败时回退到 POST，仍能出预览；要使用缓存和新工具，刷新页面或重启 DSH。

## MMD 标签里没有输入框

这是预期行为：MMD 标签是整页工作台，普通 composer 被隐藏，和 dsh-context 的上下文页面一致。要聊天切回「对话」；审批与计划确认仍会显示。

## 技能在 `/` 菜单里找不到

输入框打 `/` 会分组显示「指令 / 技能 / 子智能体」。技能按名称过滤，例如 `/mmd`。插件注册的技能名是 `mmd-sandbox-dev`。
