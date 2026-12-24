# CAD Atelier v1.5.0 Git 分发与治理（替代 1.4.0 旧说明）

**请先读 GOVERNANCE.md。** 旧 v1.4.0 的“把 CAD_ATELIER_MEMORY_PATH 指向 playbook/memory.json 并直接 push”做法已废止——多人/多 AI 直接写同一公共记忆会导致坏经验污染。

- Canonical 公共记忆（只读）：`playbook/memory.json`，锁在 `playbook/CANONICAL.lock.json`。当前 revision 38，方法 M001–M003，规则 L001–L006。
- 每台电脑的自用工作副本：`node scripts/init-local-playbook.mjs --target .cad-atelier-local/memory.json`，然后只把 `CAD_ATELIER_MEMORY_PATH` 指向这个未跟踪文件。`.gitignore` 已忽略 `.cad-atelier-local/`。
- 获取 owner 新认可：`git pull --ff-only` → `node scripts/merge-canonical.mjs --target .cad-atelier-local/memory.json`。脚本只补入 canonical 新条目，不覆盖工作日志；编号冲突会停下报错。
- 你本机做的 `learn`/验收通过的单件方法仅本机有效。回传：`node scripts/make-proposal.mjs --author ... --kind method|lesson --id ... --target .cad-atelier-local/memory.json` → 生成 checksum 封存的 `proposals/pending/*.json` → 自己的 fork 建分支 → 只提交该提案 → 对 main 开 PR → owner 审核。PR 修改 `playbook/memory.json` 会被 `scripts/validate-governance.mjs` 判失败。
- owner 晋升：审 evidence → 手工 append canonical → `node scripts/seal-canonical.mjs` → `node scripts/validate-governance.mjs` → commit/tag；`proposals/archive/` 留追溯。切勿把“contributor-reported acceptance”当已核实。
- `memory-v3.js` 的 saveMemory 有 canonical 写入硬拒绝；只有 owner 使用 `CAD_ATELIER_ALLOW_CANONICAL_WRITE=1` 才能直接写。跨机同步的历史本地实测证据保留在 workspace 的 `高压六通_读图证据/git_sync_test/TEST_RESULT.json`（当时未发布时的实验，不是现在的治理流程）。
