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
- `{{art:图名}}` 的图名是否与资产表一致。

## 上传文件失败

- 单文件上限 12 MB。
- 图片支持 png / jpg / webp / gif；音乐支持 mp3 / wav / ogg / m4a。
- 上传按类型写进 `assets/images`、`assets/audio`、`assets/videos`，不会同步到平台。

## 技能在 `/` 菜单里找不到

输入框打 `/` 会分组显示「指令 / 技能 / 子智能体」。技能按名称过滤，例如 `/mmd`。插件注册的技能名是 `mmd-sandbox-dev`。
