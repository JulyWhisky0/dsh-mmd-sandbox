# Changelog

All notable changes to `dsh-mmd-sandbox` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- 工作台“保留偏好刷新”和 UI 测试 `reload: "keep"` 可在当前预览模拟一次 localStorage 恢复。
- `expectTargets` 支持放大字号并检查控件尺寸、换行、重叠、溢出和点击遮挡。
- `expectScreenshot` 按视口和设备模式比较 PNG 截图，返回变化比例、差异区域和标记图。默认只读比较。

## [0.2.0] - 2026-12-10

### Added
- **Universal MCP CLI entrypoint**: Added `"bin": { "mmd-sandbox-mcp": "./lib/mcp.mjs" }` with shebang and optional `@deepseek-ai/cordis` peer dependency so `dsh-mmd-sandbox` can run directly in any MCP client (`npx -y dsh-mmd-sandbox`), Antigravity, or DeepSeek Harness without extra setup.
- **SBK `ui-choices.js` upgrades**:
  - Multi-group action block parser `SBK.ui.choices.parseGroups(raw, tags)` (e.g., `[玩家行动]` + `[NPC行动]`).
  - Generic `[短标题=完整行动文本]` line syntax alongside `[选项=标题|说明]`.
  - `sendMode: "append"` using `sdk.input.add()` (with `get`/`set` fallback) and `appendSeparator`.
  - Sticky bottom latest-turn action dock `SBK.ui.choices.dock(opts)` (also declaratively configurable via `choices.dock` / `choices.groups`) with auto-clear on `conversation:switch`.
- **SBK `ui-roster.js` multi-skin support**:
  - Static helper `SBK.ui.roster.indexPortraits(list)` grouping portrait variants (`_default`, `_pajamas`, `_swimsuit`, etc. or explicit `group`/`skin`).
  - Per-session skin persistence via `SBK.store` with `skinsOf()`, `getSkin()`, `setSkin()`, inline skin switcher pills on roster cards, and `conversation:switch` reload.
- **Static check `persona-equals-beginning`**: `mmd_check` now reports an error when `src/persona.txt` and `src/beginning.txt` are non-empty and identical to prevent accidental file overwrites.
- **Cross-platform browser auto-discovery**: `findBrowser()` now checks Windows user-level `%LOCALAPPDATA%` Chrome/Edge/Chromium installs and Linux `which`/PATH, Snap, and Flatpak paths.
- **Open-source documentation**: Added `CHANGELOG.md`, `CONTRIBUTING.md`, `SECURITY.md`, GitHub issue/PR templates, and three-host installation documentation.

### Changed
- **Live-verified `[data-host]` host-styling overhaul**:
  - Updated `templates/host-styles/core.css` and `all-21.css` to override all 16 live UniApp inline standard `--*` CSS custom properties and 15 `persona` `--lo*` camelCase custom properties with `!important`, plus `.theme-dark` light-theme compatibility for `model-setting` and `summary`.
  - Upgraded `lib/engine/host-styles.mjs` (`projectPalette` / `renderHostStyleTemplate`) to support automatic dark/light palette detection and derived `muted`, `cardBg`, `inputBg`, and `accentText` tokens.
  - Updated `host-contract.json`, `sandbox_host_preview.py`, and `references/platform-ui.md` (§3.5) to reflect live platform DOM structures, inline custom properties, and out-of-tree `.u-popup`/`.u-mask` boundaries.
- Unified version fallbacks (`0.2.0`) across `lib/mcp.mjs`, `lib/mcp-app.mjs`, `scripts/install-antigravity.mjs`, and docs; aligned component counts (`13`) across `README.md` and `SKILL.md`.

### Fixed
- **Preview 3x cover base64 bloat**: `lib/vendor/build-preview.py` now embeds `data:` cover URLs once inside `__MMD_SANDBOX_SIM_CONFIG__.roleAvatar` and hydrates `[data-chat="root"]` background and header avatar synchronously at runtime, cutting preview HTML size by ~66% for cards with large embedded covers.
- **Spurious SBK theme boot warning**: `lib/vendor/build_sbk.py` no longer injects default `theme` tokens into `sbk-boot` when `theme.js` is not in the bundled asset plan, and emits a build-time warning if `theme`/`presets` was explicitly configured without `theme.js`.

## [0.1.7] - 2026-10-01

### Highlights
- Complete MMD sandbox (`chatVersion: 1`) card workbench with 12 core tools, SEP-1865 Antigravity MCP App, SBK 3.0 36-module runtime, 21 `[data-host]` host-style scaffolding, Character Card V2 JSON/PNG export, isolated sandbox preview, and zero-dependency Chromium CDP UI testing.
