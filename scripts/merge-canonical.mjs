import fs from "node:fs";
import path from "node:path";
import {CANONICAL_PATH, readJson, writeJson, targetFromArgAndEnv} from "./lib-governance.mjs";
const argv=process.argv.slice(2); const target=targetFromArgAndEnv(argv);
if (path.resolve(target)===path.resolve(CANONICAL_PATH)) { console.error("REFUSE: never merge into the canonical file itself."); process.exit(2); }
if (!fs.existsSync(target)) { console.error("No local working memory. Run scripts/init-local-playbook.mjs --target <path> first."); process.exit(3); }
const local=readJson(target); const c=readJson(CANONICAL_PATH); const norm=s=>String(s).replace(/\s+/g," ").trim();
const added={principles:[],lessons:[],methods:[]}; const conflicts=[];
for (const p of c.principles||[]) { if (!(local.principles||[]).some(x=>x.id===p.id||norm(x.text)===norm(p.text))) { local.principles.push({...p}); added.principles.push(p.id); } }
for (const l of c.lessons||[]) { if ((local.lessons||[]).some(x=>norm(x.text)===norm(l.text))) continue; let id=l.id; if ((local.lessons||[]).some(x=>x.id===id)) { let n=1; while((local.lessons||[]).some(x=>x.id==="L"+String(n).padStart(3,"0"))) n++; id="L"+String(n).padStart(3,"0"); } local.lessons.push({...l,id,canonicalSource:l.id}); added.lessons.push(l.id+"->"+id); }
for (const m of c.methods||[]) { const same=(local.methods||[]).find(x=>x.id===m.id); if (same) { if (norm(same.summary)!==norm(m.summary)||same.title!==m.title) conflicts.push({id:m.id,localTitle:same.title,canonicalTitle:m.title}); continue; } local.methods.push({...m}); added.methods.push(m.id); }
if (conflicts.length) { console.error("CONFLICT: local and canonical reuse the same method id for different content. Do not overwrite. Resolve manually before continuing:",JSON.stringify(conflicts)); process.exit(4); }
const total=added.principles.length+added.lessons.length+added.methods.length;
if (total) { local.revision=Number(local.revision||1)+1; local.updatedAt=new Date().toISOString(); local.canonicalRevisionSeen=c.revision; writeJson(target,local); }
console.log(JSON.stringify({ok:true,added,total,localRevision:local.revision,canonicalRevision:c.revision,path:target},null,2));
