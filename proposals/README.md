# 贡献提案目录

这里只放待 owner 审核的**提案**，不是工坊认可的方法。

- 用 `node scripts/make-proposal.mjs --author <名字> --kind method|lesson --id <Mxxx|Lxxx> --target .cad-atelier-local/memory.json` 生成 `pending/*.json`。
- 提案状态必须保持 `pending_owner_review`；文件带 checksum，改动任何字段校验都会失败。
- 在自己 fork 的分支只提交这个提案文件，开 Pull Request 到 main；**不要修改 `playbook/memory.json`**。
- owner 审核通过后由 owner 把内容追加到 canonical、移到 `archive/` 并重封 canonical lock。未合并前不作为公共规则加载。
- 被拒提案不合并即可；不要把未验收的本地文件或 token 放进提案。
