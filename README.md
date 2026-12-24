# CAD Atelier｜图纸先行的 SolidWorks 工坊 · v1.6.0


---



## ♻ v1.6.0 自动保留规则（只留精华，省空间）

- **验收通过 → 自动归位**：`cad_atelier_review(approved:true)` 现在先调用 `lib/artifact-retention.js` 把当前最终包哈希校验后复制到 `D:\Deepseek模型\<标题>\`（若重名则自动加 `_2`），再更新 memory 中 artifacts 路径并删除旧工作目录；`pipeline.log`、`build_log.json`、`.cad_atelier_task.json`、`_zoom*` 等临时文件不会进归档。归档成功后返回的 `archive` 字段有归档目录与文件数；如果归档失败返回 `archive_failed`，不会把通过状态写进记忆，原候选也不删。
- **用户退回 → 立即删**：`cad_atelier_review(approved:false)` 记录 feedback 后，自动删除该轮未通过候选目录并把 iteration.artifacts 置空（保留文字审计记录）。
- **audit 低于门槛 → 立即删**：`cad_atelier_audit` 得出 `needs_revision` 时删除当前候选目录。
- **新 iteration 取代旧候选 → 删除旧目录**：`cad_atelier` 生成下一轮时自动清理同一 part 以前 iteration 的候选；若旧版和新版共用同一 output_dir，只清旧 iteration 的路径记录，绝不删新文件。
- **等待验收的候选不误删**：两轮 audit 通过、状态 awaiting_user_approval 的候选在用户回复之前仍保留；一旦用户退回或换新轮就自动清理。
- **归档区受保护**：清理器只删除带 `schema: cad-atelier/step-to-poster/v1` manifest 的生成目录，永不删 `D:\Deepseek模型` 归档区。归档根目录可用 `CAD_ATELIER_ARCHIVE_ROOT` 覆盖（其它电脑用），Windows 默认是 `D:\Deepseek模型`。
- 测试：`node scripts/test-retention-v3.mjs` 用临时目录验证 4 条路径（归档、用户退回、失败 audit、旧 iteration 清理）；不会改真实工坊记忆或真实 D 盘归档。


---

## ⚠ v1.5.0 治理（先读 GOVERNANCE.md）

- `playbook/memory.json` 是 **owner 审核的 canonical 公共记忆**（revision 30、M001/M002、L001–L005；已剥离本地路径、intake、runs 等私有工作日志）。**不是工作草稿文件，不要直接写入**。
- 新电脑/其他 AI 请先建本机工作副本：`node scripts/init-local-playbook.mjs --target .cad-atelier-local/memory.json`，把 `CAD_ATELIER_MEMORY_PATH` 指向 `<clone>/.cad-atelier-local/memory.json`。之后 pull 后运行 `node scripts/merge-canonical.mjs` 只合并 owner 新认可的知识。
- 别人要回传经验：本机有证据后运行 `node scripts/make-proposal.mjs ...` 生成 `proposals/pending/*.json`，在自己 fork 开 PR。**PR 不得编辑 playbook/memory.json**，必须 owner 审核后手工晋升。
- 自动校验：`node scripts/validate-governance.mjs`；GitHub Actions 对 PR 运行；`memory-v3.js` 拒绝把 canonical 当工作记忆写入。
- 完美描述见 [GOVERNANCE.md](GOVERNANCE.md)；通用 AI 安装话术见 [AI_INSTALL_PROMPT.md](AI_INSTALL_PROMPT.md)。 v1.4.0 以下历史说明保留供追溯；其中“直接环境变量指向 playbook/memory.json 并推送”的旧说法已被本节废止。

一个安装在 DSH **desktop** profile 的专属 Host 插件，把「二维图先读懂 → 生成 SolidWorks 原生与结构海报 → 图纸自检 → 用户验收 → 方法入库」做成有状态、可审核、可长期更新的工作流。

## 必须的作业顺序（插件 guidance 与门禁共同执行）

1. **先看二维图**：用户给 DWG / DXF / PDF 时，先真正读图，然后调用 `cad_atelier_intake` 登记 `understood_summary`（关键尺寸、特征、孔/螺纹、注释）与 `questions`。
   - 有不懂或图纸有问题：把工具返回的 `questions` 问用户并**等待**；工具状态为 `questions_for_user`，此后 `cad_atelier` 会被门禁拒绝。
   - 用户答复后，把答复摘要放进 `answers_from_user`，以 `questions: []` 再调用 intake；只有状态变为 `ready_to_model` 才允许建模。
   - 图纸清楚：先明确告诉用户“**图纸已看懂，无阻塞问题**”，再用返回的 `intake_id` 调用 `cad_atelier`。
2. **建模**：`cad_atelier(step_path, intake_id, drawing_files)` 用 SolidWorks `LoadFile4` 直接导入 STEP，另存原生 `.SLDPRT`，读取 Body2 实测数据并自动设计海报。返回的 `status: ready` **只是候选初稿**，不是验收通过。
3. **交付前至少两轮不同的图纸比对**：`cad_atelier_audit(part_id, drawing_files, checks)`。
   - checks 必含四类：`dimensions`(35分)、`holes`(25分)、`appearance`(25分)、`annotations`(15分)。
   - 状态因子：`matched`=1；`minor`=0.7；`not_applicable`=1（必须在 detail 说明图中确实没有该类要求）；`mismatch`/`unverified`=0。
   - 两轮必须是**不同证据**（完全相同的 checks 指纹被拒）；每轮写清 drawing callout vs 3D 实测值和比较视角。
   - 通过门槛：**自检 ≥85 分、零 mismatch/unverified、至少 2 轮** → `status: ready_for_user_review`。不达门槛的轮次不可交付，需修订后重新 `cad_atelier` 为下一 iteration 并重新做两轮。
4. **请用户验收**：将候选与所有 `minor`/简化说明如实给用户；等用户明确说通过。
5. **通过才升级方法**：`cad_atelier_review(part_id, approved:true, method_summary)` 将该零件可复用方法写入 `methods` 并加 revision。用户指出偏差或不满 → `cad_atelier_review(part_id, approved:false, feedback)`，记退回但不升级；修改后重新生成新 iteration、重新两轮 audit。
6. **用户教的规则**：`cad_atelier_learn(rule, context?)` 立即持久化；`cad_atelier_playbook` 随时读取原则、规则、已认可方法和当前零件状态。新任务开始前先读。

> 现在不允许“看完图就静默开画”。读图有疑问必须先问；自检未过或用户未通过的方法绝不会进入 `methods`。

## 安装状态

- Bundle：`@local/cad-atelier@1.2.1`，经 `plugin_manager.install_bundle` 安装到 **desktop** profile；Plugin Manager 显示名 **CAD Atelier｜三维模型工坊**，原创 icon.svg 与详情预览 docs/preview.jpg。
- Profile 包路径只是指向工作区的 link；源码目录就是包目录。
- 长期记忆：`%DSH_HOME%\cad-atelier\memory.json`（以及人读版 `playbook.md`）。当前已验证 revision 8：8 条内置原则 + 2 条用户教过的规则（新装种子含 10 条原则） + **1 条用户认可的方法 M001**（新装种子也自带）。用户已明确回复“通过”，已调用 `cad_atelier_review` 升级。
- 本轮实际 part：`part-ea480636a6`（密封块，iteration 1），两轮 audit 自检 **88/100**；用户回复“通过”后已调用 `cad_atelier_review approved:true`：`status: approved`，方法 **M001 version 1** 已写入长期方法库（revision 8，methods=1）。**时序说明（审查纠正）**：这个候选和两轮 audit 是在读图 intake 新门禁上线之前生成的；随后才补登记了 intake（intake-d5691955a1bcc1d4，意图字段亦自注为“历史已生成候选的补读图登记”）。因此本样例不能证明“先读图→建模型”的新顺序已被完整端到端跑通：新顺序由独立门禁测试验证（无 intake 的 cad_atelier 被拒；有疑问的 intake blocked，答复后才 ready）。

## Model-facing tools

- `cad_atelier_intake`：二维图读图登记/疑问阻断。
- `cad_atelier`：STEP → SolidWorks .SLDPRT + 自动设计海报的候选初稿；记录 part_id、iteration。
- `cad_atelier_audit`：两轮图纸比对 / ≥85 分 / 零 blocking 的交付门禁。
- `cad_atelier_review`：记录用户验收 verdict；通过后升级方法，不通过只记反馈。
- `cad_atelier_learn`：用户教的一般规则。
- `cad_atelier_playbook`：读取长期记忆与方法库。

## 输出

默认 `<STEP 同目录>/<stem>_三维工坊/`；可用 output_dir 指定：

- `<标题>.SLDPRT` — SolidWorks 原生单一实体（直接 STEP 导入，无缩放/重画）。
- `<标题>_结构海报.png` — 2400 × 3040 px、300 dpi；同布局 `.jpg`。
- `hero_render.png` / `view_front.png` / `view_top.png` / `view_right.png` / `iso_orb.png` — 双色处理的真实 SolidWorks 视口渲染。
- `poster.html` — 可编辑的 HTML/CSS 版式。
- `manifest.json` — schema、实测几何、源 STEP SHA-256、主题、产物路径。
- `pipeline.log` — 导入/测量/截图/异常日志。

自动美术：按形体自动选 `松石铜光 / 靛蓝银雾 / 朱砂暖沙`；主视觉是等轴测，下方是三向正投影、三张实测卡和 READING NOTE。

## 测量字段与限制

- 实测：外包络 W(X)×D(Z)×H(Y)、体积、表面积、Body2 数量、面数、边数；可算包络利用率 = 体积 / 外框体积。
- 不猜材料密度、不计算质量；不伪称图纸公差；不猜孔功能；螺纹简化必须在交付说明中显式标注。海报若写实测值就只来自导入实体。
- **v1.2 仍以 STEP 为几何源**：intake 能读图提疑、audit 能按图把关，但引擎不能只凭 DWG/PDF/DXF 自动重建新的三维形状；若只给二维图，需要先由人/其它建模链路提供 STEP。
- 自动流水线支持 SolidWorks 2027、单个 solid body 的零件 STEP；多实体/装配/非零件文档 → `needs_feedback`，不偷偷取其中一个。
- 运行时 Windows + 本机 DSH Python（Pillow、numpy）+ Edge/Chrome；插件自带 `vendor/pywin32`。SolidWorks 未运行会由 COM 自动启动；只关闭自己导入的那份文档，不关闭用户其它文档。
- 可选环境变量：`CAD_ATELIER_PYTHON`、`CAD_ATELIER_BROWSER`、`CAD_ATELIER_SW_TLB`、`CAD_ATELIER_MEMORY_PATH`。
- 本机 GUI 视觉显示在没有浏览器控制的情况下只完成了元数据/资源 JSON 校验，没有做 Plugin Manager 截图级验证。

## 移植给其他 AI

打包件：`CAD_Atelier_Plugin_v1.3.0.zip`（工作区根）。解压后读包根 `AI_INSTALL_PROMPT.md`；给用户的粘贴语在 `SEND_TO_OTHER_AI.md`，另有 `START_HERE_用户说明.txt`。该包是 DSH Host 插件（需要对方有 DSH 的 plugin_manager），不是任意 AI 平台都能直接加载的通用插件；非 DSH 环境需要另行适配。安装包的发种子含 10 条原则与已认可的 M001 密封块方法（rev 1 起步）；本机私有记忆不会自动跨设备同步，可人工发送 memory.json 审查。


## v1.4.0 修订（staging）

- 修正 SolidWorks API SI 单位：GetPartBox/GetMassProperties 的米制结果换算为毫米后再写海报与清单，避免 150 mm 被写成 0.15 mm。
- 修正重跑同路径时旧 SLDPRT 仍被 SolidWorks 打开：新一轮先关闭本工坊同名候选并移除旧文件；SaveAs3 返回非0即报错，不再把旧文件当新候选。
- 强制 L004 装饰螺纹线：STEP 导入、测量后在保存/截图前，自动为 2×M20×1.5-6H、4×3/4-16 UNF-2B、4×M6 的孔口调用 IFeatureManager.InsertCosmeticThread3（深入视图方向后选边），共10个 CosmeticThread；保存后重开文件复核原生特征与渲染线纹。
- 保存后重新打开刚保存的原生文件再截图，确保装饰螺纹效果进入海报和视图。
- 新增加工偏好：对本例4个Ø2工艺孔，用户判定全部删除，不能擅自把工艺孔画成实体小孔。


## v1.4.0 已验收

- 用户明确回复“通过”，已调用 cad_atelier_review approved:true。
- 新增已认可方法 **M002 高压六通 v1**（自检 97.8 分）：删除4个Ø2工艺孔、10个 SolidWorks CosmeticThread 装饰螺纹线均已写入。
- 本仓库 `playbook/memory.json` 为 canonical 公共记忆（revision 30，含 M001、M002 和 L001–L005）。**旧说法“直接把这个文件作为工作记忆并 push”已废止，按 v1.5.0 GOVERNANCE.md 用本地工作副本+提案。**


## v1.6.1 螺纹装饰线通用化修复

- `cosmetic_threads.py` 原来把高压六通的10个M20/UNF/M6目标写死并在找不到对应圆边时抛错，导致新阀芯（无内螺纹）第一步建模就在装饰螺纹线步骤失败。
- 现改为：先按目标特征集合判断，存在已知匹配孔时才按视图可见性插入；若完全无匹配目标则记录 `CosmeticThread skipped: no recognized tapped-hole target edges on this part` 并正常继续。
- 对阀芯HP-230612-3：1实体19面32边，cosmetic_thread_count=0（图纸只有A型中心孔，无内螺纹，不应强加螺纹装饰线）。
- **仍需遵守L004**：若图纸有真实螺纹孔，不能把这处“无匹配则跳过”当成不做的借口；出现新螺纹几何时应扩展可匹配目标/方式并实际做装饰螺纹线。
