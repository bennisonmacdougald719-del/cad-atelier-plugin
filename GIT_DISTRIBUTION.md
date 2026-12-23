# CAD Atelier Git 分发与跨电脑升级

> 状态：v1.4.0 staging，等待远程仓库 URL 与凭据后发布。

## 安装到另一台电脑
1. 在 DSH 的 Plugins → Add plugin 里选择/粘贴本仓库地址（安装 spec）；或在该仓库的本地 clone 目录上使用插件管理器的 bundle 安装入口。
2. 安装后打开一次 CAD Atelier 的 `cad_atelier_playbook`，确认 methods / lessons 是新版种子。
3. 插件本体和工坊记忆必须都能更新：插件代码从 Git 拉新版本；工坊记忆也要从共享分支同步。

## 为什么单独拉插件不够
本机语义状态默认在 `%DSH_HOME%\cad-atelier\memory.json`，不在插件包里。A 电脑上的 `cad_atelier_review(approved:true)` / `cad_atelier_learn` 只改 A 的本地文件。只 clone 插件不能看到 B 的升级。

## 双向同步约定（待远端建立后激活）
- 共享工坊状态放在 Git 仓库的 `playbook/memory.json`（独立于 plugin 代码分支/提交，减少合并冲突）。
- 每台电脑设置环境变量 `CAD_ATELIER_MEMORY_PATH=<本机仓库clone>\playbook\memory.json`。
- 开始新图纸前先 pull（fast-forward）；在完成 `cad_atelier_review` 或 `cad_atelier_learn` 后 push。若 push 被拒，先 fetch/rebase 再重试；同一时刻只让一台机写入。
- 验收结果要附带 method_summary；不要推未验收的草稿为 approved。
- 各机使用自己的只写该仓库凭据；凭据不进仓库。
- 待获得远程 URL 后，本目录初始化 Git 提交并投送远端；再用两个克隆模拟 A/B 验证：A learn/review → push → B pull 可见；B review → push → A pull 可见。

## 验证记录
- 目前只完成本地 staging 文件与 Git 提交；远程发布和跨机验证尚未执行（没有远端/凭据）。