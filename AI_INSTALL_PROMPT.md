# 给其他 AI 的安装话术（v1.6.1 公开协作版）

把下面整段复制给有本地终端/文件读写能力的 AI。它不要求是 DeepSeek Harness。

```text
请把 CAD Atelier 安装成你的本地长期技能，并遵守它的记忆治理，避免未经审核的“经验”污染公共方法库。

仓库（public）：https://github.com/bennisonmacdougald719-del/cad-atelier-plugin.git
使用 tag：v1.6.1。不要使用旧版本 v1.4.0。

1. Clone：git clone --branch v1.6.1 --depth 1 https://github.com/bennisonmacdougald719-del/cad-atelier-plugin.git ~/cad-atelier-plugin（如果目录已存在，先检查其 remote/本地改动，不要覆盖）。确认 package.json 版本是 1.6.1。
2. 阅读仓库的 GOVERNANCE.md、README.md、lib/orchestrator-v3.js 和 lib/memory-v3.js。你是贡献者：playbook/memory.json 是 owner 审核过的 canonical 公共记忆，绝对不要直接编辑或往它写入。
3. 在 clone 里建立你自己的本机工作副本：
   node scripts/init-local-playbook.mjs --target .cad-atelier-local/memory.json
   然后把你的命令会话环境变量 CAD_ATELIER_MEMORY_PATH 设为这个 .cad-atelier-local/memory.json 的绝对路径（Windows PowerShell 用 $env:...）。以后所有 learn/intake/draft/audit/review 只写你的工作副本。
4. 把你的持久技能/上下文写好：新图纸先读二维图并登记 intake；有阻塞问题先问用户；图纸清楚才生成；候选做至少两轮 dimensions/holes/appearance/annotations 的 audit，≥85 且无 mismatch/unverified；只有用户明确验收通过后才可在本机调用 review 记录单件方法。具体函数用 lib/orchestrator-v3.js 的导出，例如 playbookFromMemory、intakeFromInput、generateFromStep、auditFromInput、reviewFromInput。你的平台若有 SKILL.md/AGENTS.md/.cursor/rules，就把这些规则和仓库路径存进去，下次新会话继续使用。
5. 验证：用 Node 导入 lib/orchestrator-v3.js 的 playbookFromMemory()，应看到 ok、revision 38、methods 含 M001 密封块、M002 高压六通和 M003 阀芯HP-230612-3（当前 canonical 38）。确认 CAD_ATELIER_MEMORY_PATH 指向 .cad-atelier-local/memory.json（不能是 playbook/memory.json）。若失败或缺少 Windows/SolidWorks/Python/Node，直接告诉我缺什么，不要假装成功。
6. 每次开始新工作前：git pull --ff-only；然后 node scripts/merge-canonical.mjs --target .cad-atelier-local/memory.json，只合并 owner 新认可的知识，不覆盖本机工作记录。
7. 当你在本机把某个新零件做到两轮 audit 通过且用户明确验收后：先运行 node scripts/make-proposal.mjs --author <你的名字> --kind method --id <你的新方法id> --target .cad-atelier-local/memory.json（或 --kind lesson --id <你的新规则id>）。它只生成 proposals/pending/*.json，状态是 pending_owner_review，不代表已经进入公共记忆。
8. 然后在你自己的 GitHub fork 建分支，只 commit 这个提案 JSON，push 到 fork，并向 owner 仓库 main 开 Pull Request。不要把提案写进 playbook/memory.json，不要直接 push main，不要 force push，不要删别人的 methods/lessons。若没有 GitHub 写权限就如实说只完成安装与本地提案，等 owner 审核。

你是在帮我安装、使用并贡献给一个有多台电脑共享方法库的 CAD 工坊：owner 的已认可方法你可以 pull 后合并进来；你的新方法必须先隔离在提案里，经 owner 审核 merged 后才算公共升级。
```
