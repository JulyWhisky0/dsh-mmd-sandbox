# Changelog

## 0.2.0

- 新增 `mmd_init`：在空白工作区的 `projects/<slug>/` 生成完整项目骨架，含人设、开场白、世界书、SBK 配置、SBK 运行时、素材目录与资产表。
- 工作区改为从会话 cwd 解析（工具用 `exec.agent.cwd`，工作台用会话列表），不再写死任何本机路径。
- Python 改为运行时自动探测：`python3` → `python` → `py -3`；不再提供 `config.python` / `MMD_PYTHON` 开关。
- `cordis.patch.yml` 去掉 `workspace` 与 `python` 配置。
- 抽出 `templates/project/`，脚手架不再依赖任何具体角色卡。
- 工作台：工作区候选接口 `/mmd/api/roots`、手动工作区路径、资产表上传与外链、三产物下载。
- 资产表按文件类型（image / audio / video / other）自动分组；图片生成 `{{art:名}}` 规则，音视频只登记地址。
- 知识库改为自包含：`platform` / `sbk` / `persona-opening` / `worldbook` / `regex` / `artwork` / `components` / `samples` / `quality`，移除三份旧 skill 的原样拷贝。
- 删除插件里的生图文档与工作流引用；素材改为上传或外链。
- 文档按可公开仓库重写，代码与文档不再出现本机路径。
