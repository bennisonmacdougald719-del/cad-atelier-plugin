import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { archiveApprovedIteration, discardIterationArtifacts, cleanupSupersededIterations } from './artifact-retention.js';

const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
export const memoryPath = process.env.CAD_ATELIER_MEMORY_PATH || path.join(home, 'cad-atelier', 'memory.json');
export const CANONICAL_PLAYBOOK_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'playbook', 'memory.json');
function samePath(a, b) { const x = path.resolve(a), y = path.resolve(b); return process.platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y; }
export function isCanonicalMemoryTarget() { return samePath(memoryPath, CANONICAL_PLAYBOOK_PATH); }

export const STUDIO_PRINCIPLES = [
  '图纸是最高依据：尺寸、公差、配合、孔径、孔位、孔型、螺纹和表面要求严格对照图纸标注；不得用未注尺寸自行决定关键几何。',
  '缺信息或标注互相冲突时先停下来问：明确说出缺了什么、存在哪些解释，不擅自选择其中一个继续。',
  '用户澄清或纠正后，用 cad_atelier_learn 记入长期工坊记忆；以后同类任务先读并遵守。',
  '渲染和版式可以自由设计，但模型事实、尺寸、孔说明与限制不得为了美观而改写、夸大或编造。',
  '图纸标注与CAD图线量取不一致时，以标注为设计依据，并在交付和成图中明确记录差异及采用的数值。',
  '凡用简化方式表达螺纹、孔、倒角或省略特征，必须在模型说明和成图中显眼标注“简化”；不得让读者误以为完整牙型已建立。',
  '每次交付候选以前，必须把 DWG/PDF/DXF 二维图纸与三维模型的尺寸、孔设计和外观至少做两轮不同证据的复核；未达 85 分或仍有不明确项时不得当作最终成品交付。',
  '完成一个零件不等于方法自动被认可：先记录本轮草稿与自检；用户明确说通过后，才用 cad_atelier_review 总结该零件制作方法并升级到方法库。用户指出偏差时进入修订轮，未通过的方法不得写成长期规则。',
  '画图前先读二维图：先看懂 DWG/PDF/DXF，再开始绘制三维模型。有不懂或图纸有问题必须先向用户提出、讨论并等待；图纸没问题也要明确告诉用户，得到确认/告知后才可自行开始建模。',
  '每完成一个零件就学习它的可复用制作方法，完成一个更新一个；但只有在用户明确验收通过后，才总结并升级到方法库。用户指出偏差就修订，不要将未通过方法写成长期规则。'
];

export const APPROVED_METHOD_SEEDS = [{
  "id": "M001",
  "part_id": "part-ea480636a6",
  "title": "密封块",
  "version": 1,
  "summary": "密封块（阶梯回转密封件）方法与验收要点 v1：①先用 cad_atelier_intake 读图，确认外廓Ø120×总高128、外圆双密封槽槽根Ø110/槽宽7.7×槽深5.0/两槽中心距27、下端面环槽Ø80×3.5、上端M48×2→中段M20×1.5→下端M60×2、中心Ø5孔及材料17-4PH/28–32 HRC等注释；不懂先问，图纸清楚才动手。②以同轴阶梯回转体建模，STEP导入SolidWorks保存原生件；用GetPartBox/Primitive实测复核，不能只凭缩略图判断。③螺纹仅用阶梯孔径+退刀槽简化，必须在交付和海报显著标注，不能冒充完整牙型；自动版海报未复排的图纸注释要列为 minor。④交付前做两轮不同证据的 audit，四类 dimensions/holes/appearance/annotations 全覆盖：第一轮逐项比标注与实测，第二轮做三向视图、体积/包络数值交叉复核；本件自检88分。⑤用户明确通过后，用 cad_atelier_review 记录该零件方法并升级方法库；用户提出偏差则退回重修并重新两轮 audit。",
  "iteration": 1,
  "checked_score": 88,
  "audit_passes": 2,
  "approvedAt": "2026-12-23T07:47:14.648Z"
}];

const CATEGORY_WEIGHT = { dimensions: 35, holes: 25, appearance: 25, annotations: 15 };
const FACTOR = { matched: 1, minor: 0.7, not_applicable: 1, mismatch: 0, unverified: 0 };
const CATEGORY_ZH = { dimensions: '尺寸', holes: '孔与特征', appearance: '外观', annotations: '图纸标注/说明' };

function now() { return new Date().toISOString(); }
function uid(prefix) { return prefix + '-' + crypto.randomBytes(4).toString('hex'); }
function sha256File(p) { return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'); }

function seedMemory() {
  const at = now();
  return {
    schemaVersion: 2, revision: 1, updatedAt: at, intakes: [],
    principles: STUDIO_PRINCIPLES.map((text, i) => ({ id: 'P' + String(i + 1).padStart(2, '0'), text, learnedAt: at })),
    lessons: [], methods: APPROVED_METHOD_SEEDS.map(x => ({...x})), parts: [], runs: [], pendingFeedback: []
  };
}

function normalize(m) {
  if (!m || typeof m !== 'object') throw new Error('Unsupported memory file');
  if (m.schemaVersion === 1) {
    m.schemaVersion = 2; m.methods ||= []; m.parts ||= [];
  }
  if (m.schemaVersion !== 2) throw new Error('Unsupported memory file');
  m.principles ||= []; m.lessons ||= []; m.methods ||= []; m.parts ||= []; m.runs ||= []; m.pendingFeedback ||= []; m.intakes ||= [];
  if (!Number.isInteger(m.revision)) m.revision = 1;
  return m;
}

export function loadMemory() {
  try { return normalize(JSON.parse(fs.readFileSync(memoryPath, 'utf8'))); }
  catch (error) {
    if (error && error.code !== 'ENOENT') { try { fs.copyFileSync(memoryPath, memoryPath + '.unreadable-' + Date.now()); } catch {} }
    const m = seedMemory(); saveMemory(m); return m;
  }
}

function writePlaybookMarkdown(memory) {
  const lines = ['# CAD Atelier 工坊记忆', '', 'Revision ' + memory.revision + ' · ' + memory.updatedAt, '', '## 原则', ''];
  for (const p of memory.principles) lines.push('- [' + p.id + '] ' + p.text);
  lines.push('', '## 用户教过的规则', '');
  if (!memory.lessons.length) lines.push('_尚无用户补充规则。_');
  for (const x of memory.lessons) lines.push('- [' + x.id + '] ' + x.text + (x.context ? '（' + x.context + '）' : ''));
  lines.push('', '## 已认可零件方法', '');
  if (!memory.methods.length) lines.push('_尚无用户验收通过的方法。_');
  for (const m of memory.methods) {
    lines.push('### ' + m.id + ' · ' + m.title + ' · v' + m.version, '', m.summary, '', '- 依据：用户验收通过 · 自检 ' + m.checked_score + ' 分 · ' + m.audit_passes + ' 轮复核 · ' + m.approvedAt, '');
  }
  try { fs.writeFileSync(memoryPath.replace(/memory\.json$/i, 'playbook.md'), lines.join('\n') + '\n', 'utf8'); } catch {}
}

export function saveMemory(memory) {
  if (isCanonicalMemoryTarget() && process.env.CAD_ATELIER_ALLOW_CANONICAL_WRITE !== '1') throw new Error('Refusing to write owner-only canonical playbook; use a local working memory copy (scripts/init-local-playbook.mjs).');
  fs.mkdirSync(path.dirname(memoryPath), { recursive: true });
  memory.updatedAt = now();
  const tmp = memoryPath + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(memory, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, memoryPath);
  writePlaybookMarkdown(memory);
}

export function memorySummary(memory = loadMemory()) {
  return {
    path: memoryPath, revision: memory.revision, principle_count: memory.principles.length,
    lesson_count: memory.lessons.length, method_count: memory.methods.length, part_count: memory.parts.length,
    principles: memory.principles.map(x => x.text), lessons: memory.lessons.map(x => x.text),
    methods: memory.methods.map(x => ({ id: x.id, title: x.title, version: x.version, summary: x.summary, checked_score: x.checked_score, approvedAt: x.approvedAt }))
  };
}

export function learn({ rule, context = '', source = 'user_taught' }) {
  const text = String(rule || '').trim().slice(0, 4000);
  if (text.length < 2) throw new Error('rule must be a non-empty string');
  const memory = loadMemory();
  const norm = s => String(s).replace(/\s+/g, ' ').trim();
  const duplicate = [...memory.lessons, ...memory.principles].find(x => norm(x.text) === norm(text));
  if (duplicate) return { status: 'already_known', id: duplicate.id, revision: memory.revision, lesson_count: memory.lessons.length, text: duplicate.text };
  const id = 'L' + String(memory.lessons.length + 1).padStart(3, '0');
  memory.lessons.push({ id, text, context: String(context || '').trim().slice(0, 1000), source: String(source || 'user_taught').slice(0, 80), learnedAt: now() });
  memory.revision += 1; saveMemory(memory);
  return { status: 'learned', id, revision: memory.revision, lesson_count: memory.lessons.length, text };
}

export function recordDraft(input) {
  const memory = loadMemory();
  const stepHash = String(input.sourceHash || '').slice(0, 64);
  if (!stepHash) throw new Error('recordDraft needs sourceHash');
  const partId = 'part-' + stepHash.slice(0, 10);
  let part = memory.parts.find(x => x.id === partId);
  if (!part) { part = { id: partId, title: input.title, createdAt: now(), currentIteration: 0, iterations: [], audits: [], reviews: [], status: 'draft_generated', method_id: null }; memory.parts.push(part); }
  part.title = input.title; part.stepPath = input.stepPath; part.updatedAt = now(); part.currentIteration += 1;
  part.status = 'draft_generated';
  const it = { n: part.currentIteration, at: now(), theme: input.theme || '', title: input.title, artifacts: input.artifacts || {}, geometry: input.geometry || {}, drawing_files: input.drawingFiles || [], drawing_notes: input.drawingNotes || '' };
  part.iterations.push(it); if (part.iterations.length > 20) part.iterations = part.iterations.slice(-20);
  memory.parts = memory.parts.slice(-60);
  const run = { id: uid('R'), at: now(), part_id: partId, iteration: part.currentIteration, title: input.title, step: input.stepPath, theme: input.theme, ...(input.runSummary || {}) };
  memory.runs.push(run); if (memory.runs.length > 40) memory.runs = memory.runs.slice(-40);
  // 省空间：新候选落盘后清除同一 part 的旧候选；若旧版和新版共用同一输出目录，只清旧记录，绝不删新文件。
  const retention = cleanupSupersededIterations(part, it);
  memory.revision += 1; saveMemory(memory);
  return { part_id: partId, iteration: part.currentIteration, revision: memory.revision, status: part.status, retention };
}

function drawFileRecord(p) {
  const abs = path.resolve(String(p));
  let st; try { st = fs.statSync(abs); } catch { return { error: '找不到二维图纸：' + abs }; }
  if (!st.isFile()) return { error: '图纸路径不是文件：' + abs };
  const ext = path.extname(abs).toLowerCase();
  if (!['.dwg', '.dxf', '.pdf'].includes(ext)) return { error: '图纸只接受 DWG / PDF / DXF：' + abs };
  return { path: abs, name: path.basename(abs), ext: ext.slice(1), bytes: st.size, sha256: sha256File(abs) };
}

function failAudit(status, message, part_id = '') { return { ok: false, status, message, part_id, audit_pass: 0, audit_count: 0, score: 0, blocking_count: 0, revision: loadMemory().revision, next_step: '修正输入后重新调用 cad_atelier_audit；不得把未完成的自检当成通过。' }; }

export function recordAudit(input) {
  const memory = loadMemory();
  const partId = String(input.part_id || '').trim();
  const part = memory.parts.find(x => x.id === partId);
  if (!part) return failAudit('unknown_part', '找不到这个 part_id；请从 cad_atelier 的 part_id 取当前工作轮。');
  if (part.status === 'changes_requested' || part.status === 'needs_revision') return failAudit('needs_new_iteration', '本轮已被退回或低于门槛。请先调用 cad_atelier 重新生成下一轮修订候选（同一 STEP 会自动沿用 part_id 并增加 iteration），再做两轮新的比对。', partId);
  if (part.status === 'approved') return failAudit('already_approved', '这个 part_id 已通过用户验收并归档；若要对新版再验收，请先调用 cad_atelier 生成新的 iteration。', partId);
  if (part.status === 'awaiting_user_approval') return failAudit('awaiting_user_review', '本轮已通过两轮自检，正在等待用户验收。请不要重复自检；把候选交给用户，用户明确通过/退回后再调用 cad_atelier_review。', partId);
  if (!Array.isArray(input.drawing_files) || input.drawing_files.length === 0) return failAudit('drawing_files_required', '必须在 drawing_files 中给出至少一个真实存在的 2D 图纸（.dwg/.pdf/.dxf）绝对路径；没有图纸证据不能完成交付前比对。', partId);
  const files = []; for (const p of input.drawing_files) { const r = drawFileRecord(p); if (r.error) return failAudit('invalid_drawing_file', r.error, partId); files.push(r); }
  const intakeCheck = checkIntakeReady('', input.drawing_files); if (!intakeCheck.ok) return failAudit('drawing_intake_required', '交付前先看二维图：'+intakeCheck.message, partId);
  if (!Array.isArray(input.checks) || input.checks.length === 0) return failAudit('checks_required', 'checks 不能为空：必须逐项对照 dimensions / holes / appearance / annotations 四类，并在 detail 写证据。', partId);
  const clean = [];
  for (const raw of input.checks) {
    const category = String(raw && raw.category || '').toLowerCase(); const status = String(raw && raw.status || '').toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(CATEGORY_WEIGHT, category)) return failAudit('invalid_check_category', '未知检查类别：' + category + '；只接受 dimensions, holes, appearance, annotations。', partId);
    if (!Object.prototype.hasOwnProperty.call(FACTOR, status)) return failAudit('invalid_check_status', '未知检查状态：' + status + '；只接受 matched, minor, not_applicable, mismatch, unverified。', partId);
    const detail = String(raw && raw.detail || '').trim();
    if (detail.length < 4) return failAudit('empty_check_detail', category + ' 这一项必须有具体的对照证据 detail。', partId);
    clean.push({ category, status, detail: detail.slice(0, 1600) });
  }
  for (const cat of Object.keys(CATEGORY_WEIGHT)) if (!clean.some(c => c.category === cat)) return failAudit('missing_category', '缺少 ' + cat + '（' + CATEGORY_ZH[cat] + '）对照证据；四个类别都要有。', partId);
  const prior = part.audits.filter(a => a.iteration === part.currentIteration);
  const fingerprint = JSON.stringify(clean);
  if (prior.some(a => a.fingerprint === fingerprint)) return failAudit('same_evidence', '这组比对证据与本轮已有的一轮完全相同。请换一个复核视角/列出新的核对项（例如先核外廓尺寸，再核孔径孔位与三向外形），重复文字不能算第二轮。', partId);
  let score = 0;
  for (const [cat, weight] of Object.entries(CATEGORY_WEIGHT)) {
    const arr = clean.filter(c => c.category === cat);
    score += weight * (arr.reduce((s, c) => s + FACTOR[c.status], 0) / arr.length);
  }
  score = Math.round(score * 10) / 10;
  const blockingCount = clean.filter(c => c.status === 'mismatch' || c.status === 'unverified').length;
  const pass = prior.length + 1;
  const audit = { n: part.audits.length + 1, iteration: part.currentIteration, pass, at: now(), score, checks: clean, drawing_files: files, fingerprint };
  part.audits.push(audit); part.updatedAt = now();
  const ready = score >= 85 && blockingCount === 0 && pass >= 2;
  let status, message, next;
  if (ready) { part.status = 'awaiting_user_approval'; status = 'ready_for_user_review'; message = '已记录第 ' + pass + ' 轮不同证据的图纸比对：自检 ' + score + ' / 100，达到 85 分门槛且没有 mismatch/unverified。请把本轮候选交给用户验收；只有用户明确通过后，才调用 cad_atelier_review（approved:true）总结制作方法。'; next = '交给用户验收；用户通过→cad_atelier_review(approved:true, method_summary)；用户不满→cad_atelier_review(approved:false, feedback)。'; }
  else if (pass < 2 && score >= 85 && blockingCount === 0) { part.status = 'more_audit_needed'; status = 'needs_more_checks'; message = '第 ' + pass + ' 轮自检 ' + score + ' 分已记录，但至少要两轮不同证据的复核；还差第 2 轮，不能交付。请换另一视角逐项复核。'; next = '再做一轮不同证据的 cad_atelier_audit。'; }
  else { part.status = 'needs_revision'; status = 'needs_revision'; message = '第 ' + pass + ' 轮自检 ' + score + ' 分，存在 ' + blockingCount + ' 个不通过/未核实项。低于 85 分门槛不能交付；请按不符项调整，然后重新调用 cad_atelier 产出下一轮，再做两轮新的比对。'; next = '修订后重新生成候选（cad_atelier）→ 再执行至少两轮不同证据的 cad_atelier_audit。'; }
  let retention = null;
  if (status === 'needs_revision') { const curIt = part.iterations.find(x => x.n === part.currentIteration); if (curIt) retention = discardIterationArtifacts(curIt, 'failed_audit'); }
  memory.revision += 1; saveMemory(memory);
  return { ok: true, status, message, part_id: partId, audit_pass: pass, audit_count: pass, score, blocking_count: blockingCount, revision: memory.revision, next_step: next, retention };
}

export function recordReview(input) {
  const memory = loadMemory(); const partId = String(input.part_id || '').trim();
  const part = memory.parts.find(x => x.id === partId);
  const fail = (status, message) => ({ ok: false, status, message, part_id: partId, revision: memory.revision, method_id: '', method_count: memory.methods.length });
  if (!part) return fail('unknown_part', '找不到这个 part_id，请使用 cad_atelier 返回的 id。');
  const curAud = part.audits.filter(a => a.iteration === part.currentIteration);
  if (input.approved === true) {
    if (part.status !== 'awaiting_user_approval' || curAud.length < 2) return fail('not_ready_for_approval', '本轮还未完成两轮≥85分且无 blocking 的图纸自检，不能升级方法。请先完成 cad_atelier_audit。');
    const summary = String(input.method_summary || '').trim();
    if (summary.length < 12) return fail('method_summary_required', '用户已通过后，请在 method_summary 里给出该零件可复用的制作方法总结（至少12字，包含关键尺寸检查、孔/外观检查与偏差处理经验）。');
    const last = curAud[curAud.length - 1];
    if (last.score < 85 || curAud.some(a => a.checks.some(c => c.status === 'mismatch' || c.status === 'unverified'))) return fail('audit_not_ready', '本轮自检未达门槛或存在未核实项，不能升级方法。');
    const version = memory.methods.filter(x => x.part_id === partId).length + 1;
    const id = 'M' + String(memory.methods.length + 1).padStart(3, '0');
    const method = { id, part_id: partId, title: part.title, version, summary: summary.slice(0, 6000), iteration: part.currentIteration, checked_score: last.score, audit_passes: curAud.length, approvedAt: now(), feedback: String(input.feedback || '').slice(0, 2000) };
    const curIt = part.iterations.find(x => x.n === part.currentIteration);
    if (!curIt) return fail('archive_failed', '找不到本轮候选记录，无法归档；验收通过尚未写入。');
    let archive;
    try { archive = archiveApprovedIteration(part, curIt, method); }
    catch (e) { return fail('archive_failed', '用户已通过，但自动归档到 D:\\Deepseek模型 失败，验收通过尚未写入工坊记忆，原候选仍保留：' + (e && e.message || e)); }
    memory.methods.push(method); memory.revision += 1;
    part.status = 'approved'; part.method_id = id; part.approvedAt = method.approvedAt; part.updatedAt = now();
    part.reviews.push({ at: now(), approved: true, feedback: String(input.feedback || '').slice(0, 2000), method_id: id });
    saveMemory(memory);
    return { ok: true, status: 'approved', message: '用户验收通过，已记录 ' + id + '（v' + version + '）并升级工坊方法库，revision ' + memory.revision + '。已自动归档到 ' + archive.archiveDir + ' 并删除原候选目录；只保留已验收包。下次作业先读 cad_atelier_playbook。', part_id: partId, revision: memory.revision, method_id: id, method_count: memory.methods.length, archive };
  }
  if (input.approved === false) {
    const fb = String(input.feedback || '').trim();
    if (fb.length < 2) return fail('feedback_required', '请把用户指出的偏差/不满意之处写入 feedback，再记录退回。');
    if (!['awaiting_user_approval', 'more_audit_needed', 'draft_generated'].includes(part.status)) return fail('unexpected_state', '当前 part 状态为 ' + part.status + '，无法记录为一次待修订退回。');
    part.status = 'changes_requested'; part.updatedAt = now();
    part.reviews.push({ at: now(), approved: false, feedback: fb.slice(0,4000) });
    const curIt = part.iterations.find(x => x.n === part.currentIteration);
    const retention = curIt ? discardIterationArtifacts(curIt, 'user_rejected') : null;
    memory.revision += 1; saveMemory(memory);
    return { ok: true, status: 'changes_requested', message: '已记录用户退回意见（未升级方法库），并自动删除本轮未通过的候选产物。请按 feedback 修订后重新调用 cad_atelier 生成新的 iteration，然后重新做两轮图纸比对；用户通过之前不得总结为长期方法。', part_id: partId, revision: memory.revision, method_id: '', method_count: memory.methods.length, retention };
  }
  return fail('invalid_approved', 'approved 必须是 true（用户已明确通过）或 false（用户指出偏差）。');
}

export function playbookSnapshot() {
  const memory = loadMemory();
  return {
    ok: true, revision: memory.revision,
    principles: memory.principles.map(x => x.text), lessons: memory.lessons.map(x => x.text),
    methods: memory.methods.map(x => ({ id: x.id, title: x.title, version: x.version, summary: x.summary, checked_score: x.checked_score, approvedAt: x.approvedAt })),
    parts: memory.parts.map(p => ({ id: p.id, title: p.title, status: p.status, iteration: p.currentIteration, method_id: p.method_id || '', latest_score: (p.audits.filter(a => a.iteration === p.currentIteration).slice(-1)[0] || {}).score || 0 }))
  };
}

export function drawingSetKey(paths) {
  const files=[]; for (const p of paths||[]) { const r=drawFileRecord(p); if(r.error) return {error:r.error}; files.push(r); }
  files.sort((a,b)=>a.path.localeCompare(b.path));
  const key=crypto.createHash('sha256').update(files.map(x=>x.sha256).join('|')).digest('hex').slice(0,16);
  return {key,files,id:'intake-'+key};
}

export function recordIntake(input) {
  const m=loadMemory(); const filesIn=input.drawing_files;
  if (!Array.isArray(filesIn)||filesIn.length===0) return {ok:false,status:'error',message:'请先提供至少一个真实存在的 DWG/PDF/DXF 图纸绝对路径 drawing_files。',intake_id:'',question_count:0,revision:m.revision,questions:[],next_step:'请用户上传/指出二维图，再读图并调用 cad_atelier_intake。'};
  const dk=drawingSetKey(filesIn); if(dk.error) return {ok:false,status:'error',message:dk.error,intake_id:'',question_count:0,revision:m.revision,questions:[],next_step:'修正图纸路径/格式后重试。'};
  const understood=String(input.understood_summary||'').trim();
  if(understood.length<15) return {ok:false,status:'error',message:'understood_summary 太短：请先真正看二维图，再写清你理解的关键尺寸/特征/注释（至少15字）。没看图不能进入建模阶段。',intake_id:'',question_count:0,revision:m.revision,questions:[],next_step:'先读图并整理理解，再调用 cad_atelier_intake。'};
  const qs=(Array.isArray(input.questions)?input.questions:[]).map(x=>String(x||'').trim()).filter(Boolean).slice(0,20);
  if(qs.length && input.questions.length>20) return {ok:false,status:'error',message:'questions 一次最多20条，请挑出真正阻塞理解的问题。',intake_id:'',question_count:0,revision:m.revision,questions:[],next_step:'精简问题后重试。'};
  let rec=m.intakes.find(x=>x.id===dk.id);
  if(!rec){ rec={id:dk.id,key:dk.key,drawing_files:dk.files,status:'new',pending_questions:[],understood:'',history:[],answers_history:[],createdAt:now()}; m.intakes.push(rec); }
  const wasPending=rec.status==='questions_for_user'||rec.pending_questions.length>0;
  const resolved=String(input.answers_from_user||'').trim();
  if(qs.length===0 && wasPending && resolved.length<2) return {ok:false,status:'needs_user_answers',intake_id:rec.id,question_count:rec.pending_questions.length,revision:m.revision,questions:rec.pending_questions.slice(),next_step:'上次的疑问还没有用户答复。请先把 questions 给用户并等待；收到答复后在 answers_from_user 记录原话摘要，再重新调用 cad_atelier_intake。不能跳过。',message:'尚有 '+rec.pending_questions.length+' 个图纸疑问待用户回答，不能开始建模。'};
  if(qs.length) rec.pending_questions=qs.slice(); else rec.pending_questions=[];
  rec.understood=understood.slice(0,8000); rec.updatedAt=now();
  rec.status=qs.length?'questions_for_user':'ready_to_model';
  rec.history.push({at:now(),status:rec.status,question_count:qs.length,resolved_from_user:resolved.slice(0,2000)});
  if(resolved && qs.length===0) rec.answers_history.push({at:now(),answers:resolved.slice(0,2000)});
  m.revision+=1; saveMemory(m);
  if(qs.length) return {ok:true,status:'questions_for_user',intake_id:rec.id,question_count:qs.length,revision:m.revision,questions:qs,message:'图纸已读，但还有 '+qs.length+' 个问题要先和用户讨论。现在停下：用 ask_user_question 逐条问用户并等待回答；绝对不能调用 cad_atelier 开始建模。',next_step:'把 questions 逐条问用户并等待；用户回答后，在 answers_from_user 记录摘要并再次调用 cad_atelier_intake。'};
  return {ok:true,status:'ready_to_model',intake_id:rec.id,question_count:0,revision:m.revision,questions:[],message:'二维图理解已登记且没有待讨论的阻塞问题。请先用一句自然语言告诉用户“图纸已看懂、无阻塞问题”，再调用 cad_atelier（带上 intake_id 和相同 drawing_files）。',next_step:'先告知用户图纸无阻塞；然后用本次 intake_id 调用 cad_atelier。'};
}

export function checkIntakeReady(intakeId, drawingPaths) {
  const m=loadMemory(); let rec=null;
  if(intakeId) rec=m.intakes.find(x=>x.id===String(intakeId));
  if(!rec && Array.isArray(drawingPaths)&&drawingPaths.length) { const dk=drawingSetKey(drawingPaths); if(!dk.error) rec=m.intakes.find(x=>x.id===dk.id); }
  if(!rec) return {ok:false,message:'必须先看二维图：没有找到对应 drawing_files 的读图登记。请先调用 cad_atelier_intake（读懂、提问/答复后再继续），不要直接建模。'};
  if(rec.status!=='ready_to_model') return {ok:false,message:'这张二维图还有 '+ (rec.pending_questions||[]).length +' 个问题待和用户讨论；请先按 cad_atelier_intake 的 questions 问用户并等待答复，不能建模。'};
  if(Array.isArray(drawingPaths)&&drawingPaths.length){ const dk=drawingSetKey(drawingPaths); if(dk.error) return {ok:false,message:dk.error}; if(dk.id!==rec.id) return {ok:false,message:'intake_id 对应的图纸与本次 drawing_files 不一致，请重新看当前图并调用 cad_atelier_intake。'}; }
  return {ok:true,intake_id:rec.id,drawing_files:rec.drawing_files.map(x=>x.path),understood:rec.understood};
}

export function noteFeedback(question, step) {
  if (!question) return null;
  const memory = loadMemory();
  const entry = { id: uid('Q'), at: now(), question: String(question).slice(0, 4000), step: String(step || '').slice(0, 500), resolved: false };
  memory.pendingFeedback.push(entry); if (memory.pendingFeedback.length > 20) memory.pendingFeedback = memory.pendingFeedback.slice(-20);
  memory.revision += 1; saveMemory(memory); return entry;
}
