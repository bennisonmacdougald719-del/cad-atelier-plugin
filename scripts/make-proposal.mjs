import fs from "node:fs";
import path from "node:path";
import {CANONICAL_PATH, PROPOSAL_ROOT, readJson, writeJson, sha256, bodyChecksum, targetFromArgAndEnv} from "./lib-governance.mjs";
const args=process.argv.slice(2); const opt=(k,d=null)=>{const i=args.indexOf("--"+k); return i>=0?args[i+1]:d;};
const author=String(opt("author","")).trim(); const kind=String(opt("kind","")).trim(); const id=String(opt("id","")).trim(); const note=String(opt("note","")).trim();
if(!author||!["method","lesson"].includes(kind)||!id){ console.error("Usage: node scripts/make-proposal.mjs --author <your-name> --kind <method|lesson> --id <M003|L006> [--note <reason>] [--target <local-memory>]"); process.exit(2); }
const target=targetFromArgAndEnv(args); if(path.resolve(target)===path.resolve(CANONICAL_PATH)){console.error("Use your private working memory, not the canonical playbook."); process.exit(2);}
const local=readJson(target), canon=readJson(CANONICAL_PATH); const norm=s=>String(s).replace(/\s+/g," ").trim();
let proposed,evidence;
if(kind==="method"){
  const m=(local.methods||[]).find(x=>x.id===id); if(!m){console.error("No method "+id+" in your local working memory.");process.exit(3);}
  if((canon.methods||[]).some(x=>x.id===id&&norm(x.summary)===norm(m.summary))){console.error(id+" is already canonical.");process.exit(3);}
  const part=(local.parts||[]).find(x=>x.id===m.part_id); if(!part){console.error("Method "+id+" has no associated part record.");process.exit(3);}
  const aud=(part.audits||[]).filter(a=>a.iteration===m.iteration).slice(-2); if(aud.length<2){console.error("Need two audit passes for the proposed iteration.");process.exit(3);}
  for(const a of aud){ if(Number(a.score)<85 || (a.checks||[]).some(c=>["mismatch","unverified"].includes(c.status))){console.error("Audit does not meet gate: score>=85 and zero blocking.");process.exit(3);} }
  const accept=(part.reviews||[]).find(r=>r.approved===true&&r.method_id===m.id); if(!accept){console.error("No locally recorded user acceptance for this method.");process.exit(3);}
  proposed={method:m};
  evidence={drawing_files:[...new Map(aud.flatMap(a=>(a.drawing_files||[]).map(f=>[f.sha256,{name:f.name,sha256:f.sha256,bytes:f.bytes}])).map(x=>[x[1].sha256,x[1]])).values()],audits:aud.map(a=>({pass:a.pass,score:a.score,at:a.at,checks:a.checks.map(c=>({category:c.category,status:c.status,detail:c.detail}))})),user_verdict_reported:{approved:true,at:accept.at,method_id:m.id,note:"Contributor-reported user acceptance; owner must verify. This is NOT canonical approval."}};
}else{
  const l=(local.lessons||[]).find(x=>x.id===id); if(!l){console.error("No lesson "+id+" in your local working memory.");process.exit(3);}
  if((canon.lessons||[]).some(x=>norm(x.text)===norm(l.text))){console.error(id+" already exists canonically.");process.exit(3);}
  proposed={lesson:l}; evidence={origin:l.source||"user_taught",context:l.context||"",recordedAt:l.learnedAt||"",note:"Contributor-reported general rule; needs owner review for scope and conflicts."};
}
const body={schema:"cad-atelier/proposal-v1",status:"pending_owner_review",kind,createdAt:new Date().toISOString(),contributor:{name:author},proposed,evidence,...(note?{note}: {})};
body.id="prop-"+sha256(JSON.stringify(body)).slice(0,10); body.checksum=bodyChecksum(body);
const safe=author.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")||"contributor";
const fname=new Date().toISOString().slice(0,10)+"-"+safe+"-"+kind+"-"+id.replace(/[^A-Za-z0-9_-]/g,"_")+"-"+body.id.slice(-4)+".json";
const outp=path.join(PROPOSAL_ROOT,fname); writeJson(outp,body);
console.log(JSON.stringify({ok:true,proposal:outp,id:body.id,status:body.status,next:"Commit ONLY this proposal file; do NOT edit playbook/memory.json; push a branch on your fork and open a Pull Request to main."},null,2));
