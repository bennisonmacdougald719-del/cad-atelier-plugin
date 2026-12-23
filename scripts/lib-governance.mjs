import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import {fileURLToPath} from "node:url";
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const CANONICAL_PATH = path.join(ROOT, "playbook", "memory.json");
export const PROPOSAL_ROOT = path.join(ROOT, "proposals", "pending");
export function readJson(p) { return JSON.parse(fs.readFileSync(p, "utf8")); }
export function writeJson(p, obj) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(obj, null, 2) + "\n", "utf8"); }
export function stable(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return "[" + v.map(stable).join(",") + "]";
  return "{" + Object.keys(v).sort().map(k => JSON.stringify(k) + ":" + stable(v[k])).join(",") + "}";
}
export function sha256(s) { return crypto.createHash("sha256").update(s).digest("hex"); }
export function bodyChecksum(obj) { const {checksum, ...body} = obj; return sha256(stable(body)); }
export function targetFromArgAndEnv(argv=process.argv.slice(2)) {
  let ti = argv.indexOf("--target"); let target = ti >= 0 ? argv[ti + 1] : null;
  if (!target) target = process.env.CAD_ATELIER_MEMORY_PATH || path.join(process.env.DSH_HOME || path.join(osHome(), ".dsh"), "cad-atelier", "memory.json");
  return path.resolve(target);
}
function osHome() { return process.env.USERPROFILE || process.env.HOME || process.cwd(); }
export {osHome};
