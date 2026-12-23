import fs from "node:fs";
import path from "node:path";
import {execFileSync} from "node:child_process";
import {ROOT,CANONICAL_PATH,PROPOSAL_ROOT,readJson,sha256,bodyChecksum} from "./lib-governance.mjs";
const errors=[]; const notes=[]; const c=readJson(CANONICAL_PATH); const lock=readJson(path.join(ROOT,"playbook","CANONICAL.lock.json"));
const cs=sha256(fs.readFileSync(CANONICAL_PATH));
if(cs!==lock.sha256) errors.push("Canonical lock mismatch: owner must run scripts/seal-canonical.mjs after a reviewed canonical change.");
if(c.revision!==lock.revision||JSON.stringify((c.methods||[]).map(x=>x.id))!==JSON.stringify(lock.method_ids)) errors.push("Canonical revision/method ids do not match its lock.");
const base=process.env.GOV_BASE_SHA||"";
if(base){ let changed=[]; try{changed=execFileSync("git",["diff","--name-only",base+"...HEAD"],{cwd:ROOT,encoding:"utf8"}).split(/\r?\n/).filter(Boolean);}catch(e){errors.push("Cannot inspect PR diff against GOV_BASE_SHA: "+e.message);} if(changed.includes("playbook/memory.json")||changed.some(f=>f.startsWith("playbook/memory."))) errors.push("PR must not edit the canonical playbook; propose a file in proposals/pending instead."); notes.push("changed files: "+changed.join(", ")); }
let files=[]; try{files=fs.readdirSync(PROPOSAL_ROOT).filter(f=>f.endsWith(".json")).sort();}catch{}
for(const f of files){ const p=path.join(PROPOSAL_ROOT,f); let pj; try{pj=readJson(p);}catch(e){errors.push(f+": invalid JSON");continue;}
  if(pj.schema!=="cad-atelier/proposal-v1") errors.push(f+": wrong schema");
  if(pj.status!=="pending_owner_review") errors.push(f+": status must remain pending_owner_review");
  if(!pj.contributor||!String(pj.contributor.name||"").trim()) errors.push(f+": contributor.name missing");
  if(pj.checksum!==bodyChecksum(pj)) errors.push(f+": checksum mismatch");
  if(!["method","lesson"].includes(pj.kind)) errors.push(f+": bad kind");
  if(pj.kind==="method"){
    const m=pj.proposed&&pj.proposed.method||{}; const a=pj.evidence&&pj.evidence.audits||[];
    if(!m.id||!m.summary||!m.checked_score) errors.push(f+": proposed method incomplete");
    if(a.length<2) errors.push(f+": needs two audit passes");
    for(const x of a){ if(Number(x.score)<85||(x.checks||[]).some(c=>["mismatch","unverified"].includes(c.status))) errors.push(f+": audit gate not met"); }
    if((c.methods||[]).some(x=>x.id===m.id&&String(x.summary).replace(/\s+/g," ").trim()===String(m.summary).replace(/\s+/g," ").trim())) errors.push(f+": proposal already adopted; move it to proposals/archive");
  } else { const l=pj.proposed&&pj.proposed.lesson||{}; if(!l.text||String(l.text).trim().length<2) errors.push(f+": proposed lesson is empty"); }
  notes.push(f+": "+pj.kind+" "+pj.id+" ("+pj.status+")");
}
if(process.env.GITHUB_ACTOR && process.env.GITHUB_ACTOR.toLowerCase()!==process.env.CANONICAL_OWNER_LOGIN && process.env.GITHUB_ACTOR){ notes.push("PR author: "+process.env.GITHUB_ACTOR); }
const out={ok:errors.length===0,canonicalRevision:c.revision,canonicalSha256:cs,methods:(c.methods||[]).map(x=>x.id),lessons:(c.lessons||[]).map(x=>x.id),pending_proposals:files.length,errors,notes};
console.log(JSON.stringify(out,null,2)); if(errors.length) process.exit(1);
