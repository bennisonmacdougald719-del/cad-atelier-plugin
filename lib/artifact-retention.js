import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';

export const ARCHIVE_ROOT = path.resolve(process.env.CAD_ATELIER_ARCHIVE_ROOT || (process.platform === 'win32' ? 'D:\\Deepseek模型' : path.join(os.homedir(), 'Deepseek模型')));

function norm(p) { const r = path.resolve(p); return process.platform === 'win32' ? r.toLowerCase() : r; }
function inside(child, parent) { const rel = path.relative(path.resolve(parent), path.resolve(child)); return rel === '' || (!!rel && !rel.startsWith('..') && !path.isAbsolute(rel)); }
function stringsOf(v, out = []) { if (typeof v === 'string') out.push(v); else if (Array.isArray(v)) for (const x of v) stringsOf(x, out); else if (v && typeof v === 'object') for (const x of Object.values(v)) stringsOf(x, out); return out; }
export function artifactDirectories(it) { const ds = new Set(); for (const p of stringsOf((it && it.artifacts) || {})) { if (path.isAbsolute(p)) ds.add(path.resolve(path.dirname(p))); } return [...ds]; }
function generatedManifest(dir) { try { const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')); return m && m.schema === 'cad-atelier/step-to-poster/v1' ? m : null; } catch { return null; } }
function transient(rel) { const b = path.basename(rel); return b === 'pipeline.log' || b === 'build_log.json' || b === '.cad_atelier_task.json' || b === '工坊记忆副本.md' || b.startsWith('_zoom') || b.endsWith('.tmp') || b.endsWith('.pyc') || rel.split(path.sep).includes('__pycache__'); }
function stamp() { return new Date().toISOString(); }

/** Delete generated candidate directories belonging to one iteration. Never touches D:\Deepseek模型 archives. */
export function discardIterationArtifacts(it, reason = 'unapproved', opts = {}) {
  const root = path.resolve(opts.archiveRoot || ARCHIVE_ROOT); const protect = new Set((opts.protectedDirs || []).map(norm));
  const r = { deleted: [], missing: [], retainedArchive: [], refused: [], errors: [], reason };
  for (const dir of artifactDirectories(it)) {
    if (inside(dir, root)) { r.retainedArchive.push(dir); continue; }
    if (protect.has(norm(dir))) { r.refused.push(dir + ' (protected current output)'); continue; }
    if (!fs.existsSync(dir)) { r.missing.push(dir); continue; }
    const m = generatedManifest(dir); if (!m) { r.refused.push(dir + ' (no CAD Atelier manifest; not deleting)'); continue; }
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 }); if (fs.existsSync(dir)) throw new Error('still exists'); r.deleted.push(dir); }
    catch (e) { r.errors.push(dir + ': ' + (e.message || e)); }
  }
  if (!r.errors.length && !r.refused.length) { it.artifacts = {}; it.artifactsDeletedAt = stamp(); it.artifactsDeletedReason = reason; }
  return r;
}

export function cleanupSupersededIterations(part, current, opts = {}) {
  const currentDirs = new Set(artifactDirectories(current).map(norm)); const out = { deletedDirs: [], errors: [], cleared: 0, skippedCurrent: 0 };
  for (const it of part.iterations || []) {
    if (!it || it === current) continue;
    const dirs = artifactDirectories(it); if (!dirs.length) { it.artifacts = {}; it.artifactsDeletedAt = it.artifactsDeletedAt || stamp(); it.artifactsDeletedReason = it.artifactsDeletedReason || 'superseded'; out.cleared++; continue; }
    if (dirs.every(d => currentDirs.has(norm(d)))) { it.artifacts = {}; it.artifactsDeletedAt = stamp(); it.artifactsDeletedReason = 'overwritten_by_new_iteration'; out.skippedCurrent++; out.cleared++; continue; }
    const r = discardIterationArtifacts(it, 'superseded_or_rejected', { ...opts, protectedDirs: [...currentDirs] });
    out.deletedDirs.push(...r.deleted); out.errors.push(...r.errors); if (r.errors.length) out.errors.push(...r.refused);
    if (!r.errors.length && !r.refused.length) out.cleared++;
  }
  return out;
}

function safeTitle(title) { let s = String(title || '未命名模型').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/g, '').trim(); return (s || '未命名模型').slice(0, 90); }
function walkFiles(dir, base = dir, out = []) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walkFiles(p, base, out); else out.push(path.relative(base, p)); } return out; }
function hash(p) { return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'); }
function replacePrefix(v, fromDir, toDir) { if (typeof v === 'string') { if (!path.isAbsolute(v)) return v; if (!inside(v, fromDir)) return v; return path.join(toDir, path.relative(fromDir, v)); } if (Array.isArray(v)) return v.map(x => replacePrefix(x, fromDir, toDir)); if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = replacePrefix(x, fromDir, toDir); return o; } return v; }

/** Archive only a finally accepted iteration to D:\Deepseek模型\<title>, verify hashes, remove originals and try to clean older candidates. */
export function archiveApprovedIteration(part, it, method, opts = {}) {
  const root = path.resolve(opts.archiveRoot || ARCHIVE_ROOT); const artifacts = it.artifacts || {};
  const native = artifacts.native_model && path.resolve(artifacts.native_model); if (!native) throw new Error('没有 native_model 路径，无法归档');
  const sourceDir = path.dirname(native);
  if (!fs.existsSync(sourceDir)) throw new Error('候选原目录不存在，无法归档：' + sourceDir);
  if (inside(sourceDir, root)) throw new Error('候选已在归档目录，不做重复移动：' + sourceDir);
  const sm = generatedManifest(sourceDir); if (!sm) throw new Error('候选目录缺少合法 manifest，拒绝归档：' + sourceDir);
  fs.mkdirSync(root, { recursive: true });
  let target = path.join(root, safeTitle(part.title || sm.title));
  for (let n = 2; fs.existsSync(target); n++) target = path.join(root, safeTitle(part.title || sm.title) + '_' + n);
  const tmp = path.join(root, '.atelier-staging-' + process.pid + '-' + crypto.randomBytes(4).toString('hex'));
  try {
    fs.cpSync(sourceDir, tmp, { recursive: true, errorOnExist: true, filter: (p) => { const rel = path.relative(sourceDir, p); return !rel || !transient(rel); } });
    const srcFiles = walkFiles(sourceDir).filter(rel => !transient(rel)); const tmpFiles = walkFiles(tmp);
    if (srcFiles.length !== tmpFiles.length) throw new Error('归档文件数量不一致');
    for (const rel of srcFiles) { if (!fs.existsSync(path.join(tmp, rel)) || hash(path.join(sourceDir, rel)) !== hash(path.join(tmp, rel))) throw new Error('归档哈希校验失败：' + rel); }
    const sourceStep = it.geometry && it.geometry.source_step ? path.resolve(it.geometry.source_step) : '';
    let movedSourceStep = '';
    if (sourceStep && fs.existsSync(sourceStep) && !inside(sourceStep, sourceDir)) { const dst = path.join(tmp, path.basename(sourceStep)); fs.copyFileSync(sourceStep, dst); if (hash(sourceStep) !== hash(dst)) throw new Error('源 STEP 归档哈希校验失败'); movedSourceStep = path.join(target, path.basename(sourceStep)); }
    fs.renameSync(tmp, target);
    fs.rmSync(sourceDir, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 });
    it.artifacts = replacePrefix(it.artifacts, sourceDir, target);
    if (it.geometry) { it.geometry.native_model = it.artifacts.native_model || it.geometry.native_model; if (sourceStep && inside(sourceStep, sourceDir)) it.geometry.source_step = path.join(target, path.relative(sourceDir, sourceStep)); else if (movedSourceStep) it.geometry.source_step = movedSourceStep; }
    it.archiveDir = target; it.archivedAt = stamp(); it.archiveMethodId = method && method.id || '';
    const cleanup = cleanupSupersededIterations(part, it, { archiveRoot: root });
    return { archiveDir: target, files: tmpFiles.length + (movedSourceStep ? 1 : 0), sourceDeleted: !fs.existsSync(sourceDir), cleanup, sourceStep: movedSourceStep || (sourceStep && inside(sourceStep, target) ? sourceStep : '') };
  } catch (e) { try { if (fs.existsSync(tmp)) fs.rmSync(tmp, { recursive: true, force: true }); } catch {} throw e; }
}
