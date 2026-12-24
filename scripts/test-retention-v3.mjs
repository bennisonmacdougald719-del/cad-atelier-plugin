import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {pathToFileURL,fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'cad-atelier-retention-'));
const memPath=path.join(tmp,'memory.json'); const archiveRoot=path.join(tmp,'archive');
process.env.CAD_ATELIER_MEMORY_PATH=memPath; process.env.CAD_ATELIER_ARCHIVE_ROOT=archiveRoot;
const canonical=JSON.parse(fs.readFileSync(path.join(root,'playbook','memory.json'),'utf8'));
fs.writeFileSync(memPath,JSON.stringify({...canonical,parts:[],runs:[],intakes:[],pendingFeedback:[]},null,2));
const mod=await import(pathToFileURL(path.join(root,'lib','memory-v3.js')).href+'?retention-test='+Date.now());
const {loadMemory,saveMemory,recordDraft,recordAudit,recordReview,recordIntake}=mod;
function candidate(dir,title){
 fs.mkdirSync(dir,{recursive:true});
 const native=path.join(dir,title+'.SLDPRT'); fs.writeFileSync(native,'native-'+title);
 const poster=path.join(dir,'poster.png'); fs.writeFileSync(poster,'png-'+title);
 const hero=path.join(dir,'hero.png'); fs.writeFileSync(hero,'hero-'+title);
 fs.writeFileSync(path.join(dir,'pipeline.log'),'temporary log');
 fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify({schema:'cad-atelier/step-to-poster/v1',title,geometry:{},artifacts:{}}));
 return {native_model:native,poster_png:poster,manifest:path.join(dir,'manifest.json'),views:[hero]};
}
function audit(pass){return {n:pass,iteration:1,pass,score:95,checks:[{category:'dimensions',status:'matched',detail:'ok evidence'}],at:new Date().toISOString()};}
function part(id,title,iter,art,status='awaiting_user_approval'){return {id,title,createdAt:new Date().toISOString(),currentIteration:1,iterations:[{n:1,at:new Date().toISOString(),title,artifacts:art,geometry:{source_step:''}}],audits:[audit(1),audit(2)],reviews:[],status,method_id:null};}

// A: explicit user acceptance -> archive to archive-root/<title>, remove source, exclude logs, keep source step.
let d1=path.join(tmp,'candidate_approved'); let a1=candidate(d1,'测试件'); let srcStep=path.join(tmp,'测试件.step'); fs.writeFileSync(srcStep,'ISO-10303-21 TEST');
let p1=part('part-test0001','测试件',1,a1); p1.iterations[0].geometry.source_step=srcStep; let m=loadMemory(); m.parts.push(p1); saveMemory(m);
let r1=recordReview({part_id:p1.id,approved:true,method_summary:'测试件自动归档方法：包含尺寸、孔、外观两轮核对与偏差处理经验。'});
assert.equal(r1.status,'approved'); assert.ok(fs.existsSync(r1.archive.archiveDir)); assert.ok(!fs.existsSync(d1)); assert.ok(fs.existsSync(path.join(r1.archive.archiveDir,'测试件.SLDPRT'))); assert.ok(!fs.existsSync(path.join(r1.archive.archiveDir,'pipeline.log'))); assert.ok(fs.existsSync(r1.archive.archiveDir+'/测试件.step')); let m1=loadMemory(); assert.ok(m1.parts.find(x=>x.id===p1.id).iterations[0].artifacts.native_model.startsWith(archiveRoot)); assert.equal(m1.methods.length,3);
console.log('A_PASS archive',r1.archive.archiveDir,'files',r1.archive.files);

// B: user rejects -> current candidate deleted and artifacts record cleared.
let d2=path.join(tmp,'candidate_rejected'); let a2=candidate(d2,'拒绝件'); let p2=part('part-test0002','拒绝件',1,a2); m=loadMemory(); m.parts.push(p2); saveMemory(m);
let r2=recordReview({part_id:p2.id,approved:false,feedback:'尺寸不对，需要重新设计。'}); assert.equal(r2.status,'changes_requested'); assert.ok(!fs.existsSync(d2)); let m2=loadMemory(); assert.deepEqual(m2.parts.find(x=>x.id===p2.id).iterations[0].artifacts,{}); assert.ok(r2.retention.deleted.length===1);
console.log('B_PASS rejected dir removed');

// C: audit failure deletes candidate; new iteration deletes superseded candidate.
let dwg=path.join(tmp,'dummy.dxf'); fs.writeFileSync(dwg,'0\nEOF\n');
let ri=recordIntake({drawing_files:[dwg],understood_summary:'测试用读图，仅用于隔离验证自动清理逻辑，不用于模型交付。',questions:[]}); assert.equal(ri.status,'ready_to_model');
let d3=path.join(tmp,'弃稿1'); let a3=candidate(d3,'弃稿1'); let r3=recordDraft({sourceHash:'a'.repeat(64),title:'弃稿',stepPath:path.join(tmp,'弃稿.step'),artifacts:a3,geometry:{source_step:''}}); let pid=r3.part_id; assert.ok(fs.existsSync(d3));
let d4=path.join(tmp,'弃稿2'); let a4=candidate(d4,'弃稿2'); let r3b=recordDraft({sourceHash:'a'.repeat(64),title:'弃稿',stepPath:path.join(tmp,'弃稿.step'),artifacts:a4,geometry:{source_step:''}}); assert.equal(r3b.iteration,2); assert.ok(!fs.existsSync(d3)); assert.ok(fs.existsSync(d4)); let m3=loadMemory(); assert.deepEqual(m3.parts.find(x=>x.id===pid).iterations[0].artifacts,{});
let checks=[{category:'dimensions',status:'matched',detail:'外廓150x50x50核对一致'},{category:'holes',status:'mismatch',detail:'孔位不对'},{category:'appearance',status:'matched',detail:'外观轮廓一致'},{category:'annotations',status:'matched',detail:'主要注释已列'}];
let r4=recordAudit({part_id:pid,drawing_files:[dwg],checks}); assert.equal(r4.status,'needs_revision'); assert.ok(!fs.existsSync(d4)); assert.deepEqual(loadMemory().parts.find(x=>x.id===pid).iterations.find(x=>x.n===2).artifacts,{}); console.log('C_PASS superseded and failed-audit dirs removed');
fs.rmSync(tmp,{recursive:true,force:true}); console.log(JSON.stringify({ok:true,archiveRootUsed:archiveRoot}));
