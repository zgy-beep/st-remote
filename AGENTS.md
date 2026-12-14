# sillytavern-cross-device-sync

> PoC 手测阶段：实现仅放在 `st-remote-poc/`，不代表正式功能已验收。

## 当前阶段

- 状态：0.1.0 隔离手测版（2026-12-14）
- 入口：`README.md` → `docs/requirements.md`、`docs/architecture.md`、`docs/open-questions.md`
- 下一步：按 `docs/mobile-remote-poc.md` 收集真实双端结果，再决定正式实现范围

## 约束

- 不改 SillyTavern 核心，不改柏宝绘及其他现有插件。
- 对外发布前执行 `~/.dsh/scripts/publish-leak-check.sh --strict`。
