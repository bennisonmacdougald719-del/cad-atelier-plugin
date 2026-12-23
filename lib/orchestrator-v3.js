import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import crypto from 'node:crypto';
import { loadMemory, learn, recordDraft, recordAudit, recordReview, recordIntake, checkIntakeReady, noteFeedback, memorySummary, playbookSnapshot } from './memory-v3.js';

const execFileAsync = promisify(execFile);
export const PLUGIN_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ENGINE = path.join(PLUGIN_DIR, 'engine', 'run_pipeline.py');

function existing(candidates) { for (const p of candidates) { try { if (p && fs.existsSync(p)) return p; } catch {} } return undefined; }

export function locatePython() {
  const home = os.homedir();
  const env = process.env.CAD_ATELIER_PYTHON || process.env.DSH_PYTHON;
  const found = existing([
    env,
    process.env.DSH_INSTALL_DIR ? '' : '',
    path.join(home, '.dsh', 'dsh-runtimes', 'dsh-primary-runtime', 'dependencies', 'python', 'python.exe'),
    path.join(home, '.dsh', 'runtimes', 'primary', 'dependencies', 'python', 'python.exe'),
    'python.exe', 'python', 'python3'
  ]);
  if (!found) throw new Error('Python runtime not found. Set CAD_ATELIER_PYTHON to a Python 3 executable.');
  return found;
}

export function locateBrowser() {
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const found = existing([
    process.env.CAD_ATELIER_BROWSER,
    path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe')
  ]);
  if (!found) throw new Error('Headless Edge/Chrome not found. Set CAD_ATELIER_BROWSER to the browser executable.');
  return found;
}

function fmt(v) { return Number(v).toLocaleString('en-US', { maximumFractionDigits: 1 }); }

export function titleFromStep(stepPath) {
  let b = path.basename(stepPath).replace(/.(step|stp)$/i, '');
  b = b.replace(/[ _.-]?(19|20)\d{2}[-_.年]?\d{1,2}[-_.月]?\d{1,2}(日)?/g, '').replace(/[ _-]+$/g, '').trim();
  b = b.replace(/_+/g, ' ').trim();
  return b || '未命名零件';
}

function defaultOutputDir(stepPath) {
  const dir = path.dirname(stepPath);
  const stem = path.basename(stepPath).replace(/.(step|stp)$/i, '').replace(/[<>:"/\\|?*]/g, '_');
  return path.join(dir, stem + '_三维工坊');
}


function genErr(memory, title, status, message, extra = {}) {
  return {
    ok: false, status, title, message,
    feedback_question: extra.feedback_question || '',
    memory_revision: memory.revision,
    artifacts: extra.artifacts || {}, geometry: extra.geometry || {},
    part_id: extra.part_id || '', iteration: extra.iteration || 0,
    next_step: extra.next_step || ''
  };
}

export async function generateFromStep(args, exec) {
  const memory = loadMemory();
  const stepInput = String(args.step_path || '').trim();
  if (!stepInput) return genErr(memory, '', 'error', '缺少 step_path：请提供 .step 或 .stp 文件的绝对路径。');
  const stepPath = path.resolve(stepInput);
  let st; try { st = await fsp.stat(stepPath); } catch { st = null; }
  if (!st || !st.isFile()) return genErr(memory, '', 'error', '找不到 STEP 文件：' + stepPath);
  if (!/\.(step|stp)$/i.test(stepPath)) return genErr(memory, titleFromStep(stepPath), 'needs_feedback', '输入文件的扩展名不是 .step/.stp。', { feedback_question: '请确认这确实是 STEP 文件，或将文件转换为 .step/.stp 后再交给我；我不会擅自把其他格式当成 STEP。' });
  if (st.size === 0) return genErr(memory, titleFromStep(stepPath), 'error', 'STEP 文件为空。');
  let fd = await fsp.open(stepPath, 'r'); let hb = Buffer.alloc(2048); let rd = await fd.read(hb, 0, 2048, 0); await fd.close();
  if (!hb.subarray(0, rd.bytesRead).toString('latin1').trimStart().startsWith('ISO-10303-21')) return genErr(memory, titleFromStep(stepPath), 'needs_feedback', '文件头不是 ISO-10303-21，不能确认这是有效的 STEP 文件。', { feedback_question: '请确认文件是否为有效 STEP；如果不是，请告诉我要处理的正确文件。' });

  const outputDir = path.resolve(String(args.output_dir || defaultOutputDir(stepPath)));
  await fsp.mkdir(outputDir, { recursive: true });
  const title = String(args.title || titleFromStep(stepPath)).trim().slice(0, 80) || '未命名零件';
  const theme = ['auto','copper','indigo','oxblood'].includes(args.theme) ? args.theme : 'auto';
  let intake_gate = null; let drawingFiles = Array.isArray(args.drawing_files) ? args.drawing_files.map(String) : [];
  if (drawingFiles.length || args.intake_id) {
    const gate = checkIntakeReady(args.intake_id || '', drawingFiles);
    if (!gate.ok) return genErr(memory, title, 'needs_feedback', gate.message, { feedback_question: gate.message, next_step: '先调用 cad_atelier_intake 读二维图并处理疑问；收到 ready_to_model 后才能 cad_atelier。' });
    intake_gate = gate; drawingFiles = gate.drawing_files;
  }
  const notes = String(args.drawing_notes || '').trim().slice(0, 800);
  const task = { step_path: stepPath, output_dir: outputDir, title, theme, drawing_notes: notes, memory_revision: memory.revision + 1, browser: locateBrowser(), python: locatePython(), plugin_dir: PLUGIN_DIR };
  const taskPath = path.join(outputDir, '.cad_atelier_task.json');
  await fsp.writeFile(taskPath, JSON.stringify(task, null, 2), 'utf8');

  let raw;
  try {
    const run = await execFileAsync(locatePython(), [ENGINE, '--task', taskPath], { cwd: PLUGIN_DIR, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' }, timeout: 540000, maxBuffer: 24 * 1024 * 1024, windowsHide: true, signal: exec && exec.signal });
    raw = String(run.stdout || '').trim();
  } catch (error) {
    let detail = (error.stderr ? String(error.stderr).slice(-2500) : '') || error.message || String(error);
    let parsed = null; try { const lines=String(error.stdout||'').trim().split(/\r?\n/); parsed=JSON.parse(lines[lines.length-1]); } catch {}
    if (parsed && parsed.status === 'needs_feedback') raw = JSON.stringify(parsed);
    else return genErr(memory, title, 'error', '自动流水线未完成：' + detail.slice(0,1200), { next_step: '看 pipeline.log 后重试；未生成候选前不要把任何图当成交付件。' });
  }
  let result;
  try { result = JSON.parse(raw.split(/\r?\n/).filter(Boolean).pop()); }
  catch { return genErr(memory, title, 'error', '自动流水线没有返回可解析的结果。'); }
  if (result.status === 'needs_feedback') {
    noteFeedback(result.feedback_question, stepPath); const m2 = loadMemory();
    return genErr(m2, result.title || title, 'needs_feedback', result.message || '需要你的图纸/设计信息才能继续。', { feedback_question: result.feedback_question || result.message || '', next_step: '把 feedback_question 原样问用户并等待回答；回答后用 cad_atelier_learn 记录规则，再继续。' });
  }
  if (result.status !== 'ready') return genErr(memory, title, 'error', result.message || '未生成模型。', { feedback_question: result.feedback_question || '', artifacts: result.artifacts || {}, geometry: result.geometry || {} });

  let rec;
  try {
    rec = recordDraft({
      sourceHash: result.geometry.source_hash, title: result.title || title, stepPath,
      drawingFiles: drawingFiles, drawingNotes: notes,
      theme: result.geometry.theme, artifacts: result.artifacts, geometry: result.geometry,
      runSummary: { step_bytes: st.size, extents_mm: result.geometry.extents_mm, volume_cm3: result.geometry.volume_cm3, solid_bodies: result.geometry.solid_bodies, faces: result.geometry.faces, edges: result.geometry.edges }
    });
  } catch (error) {
    return genErr(memory, result.title || title, 'error', '候选图文件已生成，但写入工坊记忆失败，不能进入验收流程：' + (error && error.message ? error.message : String(error)), { artifacts: result.artifacts, geometry: result.geometry });
  }
  const m2 = loadMemory();
  return {
    ok: true, status: 'ready', title: result.title || title,
    message: '已生成第 ' + rec.iteration + ' 轮候选初稿：SolidWorks 直接导入 STEP 并保存原生实体，自动排版海报也已完成。候选尚未完成交付前图纸自检，不得当成最终成品。',
    feedback_question: '', memory_revision: m2.revision, artifacts: result.artifacts, geometry: result.geometry,
    part_id: rec.part_id, iteration: rec.iteration,
    next_step: '现在必须用 cad_atelier_audit 对 2D 图纸（DWG/PDF/DXF）做交付前比对：part_id=' + rec.part_id + '，drawing_files 填真实图纸绝对路径，checks 同时覆盖 dimensions、holes、appearance、annotations；至少两轮不同证据，自检必须≥85 分且没有 mismatch/unverified。未过门槛先改，再重新生成下一轮。'
  };
}

export function auditFromInput(args) { try { return recordAudit(args || {}); } catch (e) { return { ok:false, status:'error', message:'自检记录失败：'+(e&&e.message||String(e)), part_id:String(args&&args.part_id||''), audit_pass:0, audit_count:0, score:0, blocking_count:0, revision:loadMemory().revision, next_step:'修正错误后重试。' }; } }
export function reviewFromInput(args) { try { return recordReview(args || {}); } catch (e) { return { ok:false, status:'error', message:'验收记录失败：'+(e&&e.message||String(e)), part_id:String(args&&args.part_id||''), revision:loadMemory().revision, method_id:'', method_count:loadMemory().methods.length }; } }
export function playbookFromMemory() { try { const s=playbookSnapshot(); return { ok:true, message:'CAD Atelier 工坊记忆 revision '+s.revision, ...s }; } catch(e) { return { ok:false, revision:0, message:'读取工坊记忆失败：'+(e&&e.message||String(e)), principles:[], lessons:[], methods:[], parts:[] }; } }

export function formatReady(r) {
  const g=r.geometry||{}, a=r.artifacts||{};
  const dims=(g.extents_mm||[]).join(' × ');
  const head = r.status === 'ready' ? '候选初稿已生成（第 ' + (r.iteration||0) + ' 轮，尚未通过图纸自检）' : r.status === 'needs_feedback' ? '需要你的确认' : '未完成';
  return [
    '【CAD Atelier】' + head,
    r.message || '',
    r.status === 'ready' ? '几何实测（STEP 导入 SolidWorks 后）：' + dims + ' mm；实体 ' + g.solid_bodies + '；面 ' + g.faces + '；边 ' + g.edges + '；体积 ' + g.volume_cm3 + ' cm³；表面积 ' + g.surface_area_cm2 + ' cm²。' : '',
    r.feedback_question ? '请向用户提出：' + r.feedback_question : '',
    r.status === 'ready' ? 'part_id：' + (r.part_id||'') + ' · iteration ' + (r.iteration||0) : '',
    r.status === 'ready' ? 'SolidWorks 原生模型：' + a.native_model + '\n海报 PNG：' + a.poster_png + '\n海报 JPG：' + a.poster_jpg + '\n清单：' + a.manifest : '',
    r.next_step ? '下一步：' + r.next_step : '',
    '工坊记忆 revision ' + r.memory_revision + '。用户给新规则/补充时用 cad_atelier_learn；未通过图纸自检前或用户未验收前，不得总结升级方法。'
  ].filter(Boolean).join('\n');
}

export function intakeFromInput(args) { try { return recordIntake(args||{}); } catch(e) { return {ok:false,status:'error',message:'读图登记失败：'+(e&&e.message||String(e)),intake_id:'',question_count:0,revision:loadMemory().revision,questions:[],next_step:'修正错误后重试。'}; } }
export function formatIntake(r) { return ['【CAD Atelier 读图登记】'+r.status, r.message||'', r.intake_id ? 'intake_id：'+r.intake_id+' · 待答问题 '+r.question_count+' 条' : '', ...(r.questions||[]).map((q,i)=>'问 '+(i+1)+'：'+q), r.next_step ? '下一步：'+r.next_step : '', '记忆 revision '+r.revision].filter(Boolean).join('\n'); }
export function formatAudit(r) {
  return ['【CAD Atelier 图纸自检】' + r.status, r.message || '', 'part_id ' + (r.part_id||'') + ' · 本轮第 ' + (r.audit_pass||0) + ' 轮 · score ' + (r.score||0) + ' / 100 · blocking ' + (r.blocking_count||0), r.next_step ? '下一步：' + r.next_step : '', '记忆 revision ' + r.revision].filter(Boolean).join('\n');
}
export function formatReview(r) {
  return ['【CAD Atelier 验收与升级】' + r.status, r.message || '', r.method_id ? 'method_id：' + r.method_id : '', r.next_step ? '下一步：' + r.next_step : '', '记忆 revision ' + r.revision + ' · 已认可方法 ' + r.method_count + ' 条'].filter(Boolean).join('\n');
}
export function formatPlaybook(p) {
  const lines=['【CAD Atelier 工坊记忆】'+(p.message||''),''];
  if (p.principles && p.principles.length) { lines.push('原则：'); p.principles.forEach((x,i)=>lines.push((i+1)+'. '+x)); }
  lines.push('', '用户教过的规则（'+(p.lessons||[]).length+'）：'); (p.lessons||[]).forEach(x=>lines.push('- '+x));
  lines.push('', '已认可零件方法（'+(p.methods||[]).length+'）：'); (p.methods||[]).forEach(m=>lines.push('- '+m.id+' · '+m.title+' v'+m.version+' · '+m.checked_score+'分\n  '+m.summary));
  lines.push('', '当前零件（'+(p.parts||[]).length+'）：'); (p.parts||[]).forEach(w=>lines.push('- '+w.id+' '+w.title+' · '+w.status+' · iteration '+w.iteration+' · latest score '+w.latest_score+(w.method_id?' · '+w.method_id:'')));
  lines.push('', '先读这些方法再动新零件；方法升级只能由用户验收触发。');
  return lines.join('\n');
}

export { learn, memorySummary, playbookSnapshot };
