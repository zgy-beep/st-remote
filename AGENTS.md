# sillytavern-cross-device-sync

> 文档阶段：只做需求与架构讨论，不写实现代码。

## 当前阶段

- 状态：讨论稿（2026-12-14）
- 入口：`README.md` → `docs/requirements.md`、`docs/architecture.md`、`docs/open-questions.md`
- 下一步：收集架构讨论意见，确认后再排实现

## 约束

- 不改 SillyTavern 核心，不改柏宝绘及其他现有插件。
- 对外发布前执行 `~/.dsh/scripts/publish-leak-check.sh --strict`。
