# CLAUDE.md

本仓库的全部约束和命令只维护一份：[AGENTS.md](AGENTS.md)。动手前先读它。

项目 Skill 的源在 `.agents/skills/`，这里是 `scripts/sync-skills.ps1` 生成的副本；改 Skill 要改源再同步。

仓库根目录的公共入口（都在根目录运行）：`npm run doctor`（只读体检）、`npm run setup`（经确认后安装）、`npm run skills:sync` / `skills:check`、`npm run browser:check`（Playwright 自检）。Playwright 只在根目录安装一份，各工程从根目录解析；浏览器实测用 `node tools/playwright/browser.mjs run --session <名字> <命令>`。
