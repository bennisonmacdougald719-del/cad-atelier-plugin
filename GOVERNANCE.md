# CAD Atelier 记忆治理 v1.5.0 — 可信主线 + 外部提案隔离

## 为什么要有这个文件
一个工坊的长期记忆会被以后所有图纸参考。别人的误解、过拟合的单件尺寸、未经核实的“经验”如果直接写进共享记忆，可能让 AI 越来越会乱做。本仓库因此把 **可信共享主线** 和 **贡献者工作区** 分开。

## 三个数据区

| 数据 | 位置 | 谁可修改 | 是否可作为长期规则 |
|---|---|---|---|
| Canonical 已认可记忆 | `playbook/memory.json` | 仅仓库拥有者审查后修改 | 是，整个工坊都会读到 |
| 本机工作副本 | 每台电脑自己指定，例如 `<clone>/.cad-atelier-local/memory.json` | 该电脑 | 只影响本机；默认不等于被大家认可 |
| 贡献提案 | `proposals/pending/*.json` | PR 贡献者只新增自己的文件 | 否，必须 owner 审核后才能并入 canonical |

`playbook/CANONICAL.lock.json` 保存 canonical 的 SHA-256、revision、方法 id 清单。任何大的改动都必须走 `scripts/seal-canonical.mjs` 重新封存，便于发现误改和回滚。

## 贡献者（其他电脑/其他 AI）怎么做

1. Clone 仓库后先建立自己的**本机工作副本**，不要直接把 `CAD_ATELIER_MEMORY_PATH` 指向 canonical：

   ```shell
   node scripts/init-local-playbook.mjs --target .cad-atelier-local/memory.json
   ```

   Windows PowerShell 设置会话变量：

   ```powershell
   $env:CAD_ATELIER_MEMORY_PATH = "<clone>\.cad-atelier-local\memory.json"
   ```

2. 正常用插件/AI 工作；`learn`、草稿、audit、review 等只改本机工作副本，不影响公共 main。

3. 获取 owner 新认可的公共升级：

   ```shell
   git pull --ff-only
   node scripts/merge-canonical.mjs --target .cad-atelier-local/memory.json
   ```

   脚本只新增 canonical 中缺少的 rules/lessons/methods，不会覆盖本机工作记录；若遇到同编号方法冲突会报错要求手工解决，不静默选边。

4. 想把自己的好经验回传：

   - 方法（零件已在本机两轮 audit 过且本机记录了用户明确通过）：
     ```shell
     node scripts/make-proposal.mjs --author <你的名字/账号> --kind method --id M003 --target .cad-atelier-local/memory.json
     ```
   - 一般规则：
     ```shell
     node scripts/make-proposal.mjs --author <你的名字/账号> --kind lesson --id L006 --target .cad-atelier-local/memory.json
     ```
   脚本只写一个带有 checksum、证据摘要、贡献者署名和 `status: pending_owner_review` 的 `proposals/pending/*.json`。

5. 在 **你的 fork** 新建分支，只提交这个提案文件，然后开 Pull Request 到 owner 仓库 `main`：
   ```shell
   git checkout -b proposal/M003
   git add proposals/pending/<新文件>.json
   git commit -m "proposal: M003 候选方法（待owner审核）"
   git push origin proposal/M003
   ```
   通过合并 PR 的方式提交，不要把主分支当共享草稿纸。

**禁止：** 直接编辑 `playbook/memory.json` 的 PR 会在校验中失败；不要 force push；不要删除已有 methods/lessons；不要把 token、私密图纸路径或原始图纸未经许可放进公开提案。

## 仓库拥有者如何审核晋升

1. 读 PR 模板、提案的 evidence 和原始图纸/尺寸证据；不把“contributor_reported_user_accepted”当成已验证事实。
2. 检查有没有：只适用于单件的过拟合尺寸被升成通用规则、与现有规则冲突、缺图纸依据、audit detail 含糊、或放大了适用范围。
3. 通过后，**由 owner** 手工把已认可的 lesson/method 追加进 canonical（不改写原有已批准条目），把 proposal 移到 `proposals/archive/` 并写 `reviewedBy/reviewedAt/proposalId` 追溯。
4. 运行 `node scripts/seal-canonical.mjs` 更新 lock，运行 `node scripts/validate-governance.mjs` 检查，提交到 main 并打新 tag（例如 v1.5.0 → v1.6.0）。一次只晋升一个主题。
5. 未通过：保留提案但不要合并；可在 PR 评论拒绝原因，必要时给 `reject_reason`。绝不自动合并。
6. 回滚：`git revert <升级提交>` 或 checkout 上一个已封存 tag；本机 canonical 由 owner 重新发放。当前 known-good 基线为 v1.6.1 / canonical revision 38（M001–M003、L001–L006）；历史 v1.4.0 / revision 30（M001–M002、L001–L005）也可回滚。

## 技术硬闸门

- `scripts/validate-governance.mjs`：验证 canonical SHA 锁和 revision；PR 的 diff 若触及 `playbook/memory.json` 直接失败；校验每个 proposal 的 schema/checksum/两轮 audit ≥85 且无 mismatch、无 unverified。
- GitHub Actions 在每次 PR 运行同一校验；仍以人工审查为准，CI **不是**自动批准。
- `memory-v3.js` 的 saveMemory 拒绝写入 canonical 路径（除非 owner 显式 `CAD_ATELIER_ALLOW_CANONICAL_WRITE=1`），防止误把工作副本指到公共文件。
- 脚本不会自动把 proposal 变成 canonical；owner 的 merge 是唯一晋升动作。
- 只有已认可的方法和规则可从 canonical 读取；pending/rejected 文件不进入 `playbookSnapshot`，不参与任何图纸判断。
