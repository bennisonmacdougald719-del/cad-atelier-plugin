import fs from "node:fs";
import path from "node:path";
import {CANONICAL_PATH, readJson, writeJson, targetFromArgAndEnv} from "./lib-governance.mjs";
const argv=process.argv.slice(2); const force=argv.includes("--force"); const target=targetFromArgAndEnv(argv);
if (path.resolve(target)===path.resolve(CANONICAL_PATH)) { console.error("REFUSE: target is the owner-only canonical playbook; choose a private local working copy."); process.exit(2); }
if (fs.existsSync(target) && !force) { console.log(JSON.stringify({ok:false,status:"already_exists",path:target,message:"Working memory already exists; not overwritten. Use scripts/merge-canonical.mjs to import new canonical knowledge."})); process.exit(3); }
const c=readJson(CANONICAL_PATH);
const w={...c, canonical:false, localWorkingCopy:true, canonicalRevisionSeen:c.revision, createdAt:new Date().toISOString(), parts:[], runs:[], intakes:[], pendingFeedback:[]};
writeJson(target,w);
console.log(JSON.stringify({ok:true,status:"initialized",path:target,revision:w.revision,methods:w.methods.map(x=>x.id),lessons:w.lessons.map(x=>x.id),next:"Set CAD_ATELIER_MEMORY_PATH to this path before starting your AI/DSH."},null,2));
