#!/usr/bin/env node
// 이미 세팅한 학원 폴더를 새 템플릿 판으로 올린다(수업·리포트 화면 /app 새 빌드, 관리자 화면, 보안 규칙 틀).
// 학원마다 다른 것(academy.json, public/academy.json, public/firebase-config.json, .firebaserc, 로고·og 그림)은 건드리지 않는다.
// 쓰는 법(새 템플릿 폴더에서):
//   node tools/update.mjs <학원 폴더>          바뀌는 파일만 보여 준다(아무것도 안 씀)
//   node tools/update.mjs <학원 폴더> --yes    복사한 뒤 그 폴더에서 apply.mjs를 다시 돌린다
// 그다음 배포는 원장님 프로젝트에: firebase deploy --only hosting,firestore --project <아이디>
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dst = process.argv[2] && path.resolve(process.argv[2]);
const yes = process.argv.includes("--yes");
if (!dst || !fs.existsSync(path.join(dst, "academy.json"))) { console.error("학원 폴더(academy.json이 있는 곳)를 적어 주세요: node tools/update.mjs <학원 폴더> [--yes]"); process.exit(1); }
if (dst === src) { console.error("템플릿 폴더 자신은 올릴 수 없어요."); process.exit(1); }

// 코드만 옮긴다. 폴더는 통째로 맞춘다(옛 빌드 조각은 지움), 파일은 하나씩
const DIRS = ["public/app", "public/assets", "public/admin", "public/r"];
const FILES = ["public/index.html", "public/og.html", "firebase.json", "firestore.rules.template", "firestore.indexes.json", "SKILL.md", "onreport/SKILL.md", "onreport/setup.mjs",
  "tools/apply.mjs", "tools/shots.mjs", "tools/update.mjs", "tools/student-template.csv"];
const KEEP = ["academy.json", "public/academy.json", "public/firebase-config.json", ".firebaserc", "public/favicon.svg", "public/logo.svg", "public/og.png", "public/apple-touch-icon.png"];

const walk = d => !fs.existsSync(d) ? [] : fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.name.startsWith(".") ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const hash = f => fs.existsSync(f) ? crypto.createHash("sha1").update(fs.readFileSync(f)).digest("hex") : "";
const add = [], change = [], del = [];
const want = new Set();
for (const d of DIRS) for (const f of walk(path.join(src, d))) want.add(path.relative(src, f));
for (const f of FILES) if (fs.existsSync(path.join(src, f))) want.add(f);
for (const r of want) { if (KEEP.includes(r)) continue; const a = hash(path.join(src, r)), b = hash(path.join(dst, r)); if (!b) add.push(r); else if (a !== b) change.push(r); }
for (const d of DIRS) for (const f of walk(path.join(dst, d))) { const r = path.relative(dst, f); if (!want.has(r)) del.push(r); }
// index.html은 apply가 제목·설명을 넣어서 늘 다르게 보인다. 머리 칸을 빼고 비교한다
const strip = f => fs.existsSync(f) ? fs.readFileSync(f, "utf8").replace(/<!-- meta:start[\s\S]*?<!-- meta:end -->/, "") : "";
const ix = change.indexOf("public/index.html");
if (ix >= 0 && strip(path.join(src, "public/index.html")) === strip(path.join(dst, "public/index.html"))) change.splice(ix, 1);

const from = (() => { try { return JSON.parse(fs.readFileSync(path.join(dst, "public/app/BUILD.json"), "utf8")); } catch { return {}; } })();
const to = (() => { try { return JSON.parse(fs.readFileSync(path.join(src, "public/app/BUILD.json"), "utf8")); } catch { return {}; } })();
console.log(`수업·리포트 화면: ${from.onReport || "알 수 없음"} → ${to.onReport || "알 수 없음"}`);
console.log(`새 파일 ${add.length} · 바뀐 파일 ${change.length} · 지울 옛 파일 ${del.length} (학원 정보·로고·Firebase 설정은 그대로)`);
const show = (t, a) => { if (!a.length) return; const big = a.filter(r => !r.startsWith("public/app/assets/")); console.log(`  ${t}: ${big.join(", ") || ""}${a.length > big.length ? `${big.length ? " + " : ""}/app 빌드 조각 ${a.length - big.length}개` : ""}`); };
show("새로", add); show("바뀜", change); show("지움", del);
if (!add.length && !change.length && !del.length) { console.log("이미 같은 판이에요."); process.exit(0); }
if (!yes) { console.log("\n실제로 올리려면 뒤에 --yes 를 붙여 다시 돌린다."); process.exit(0); }

for (const r of [...add, ...change]) { const t = path.join(dst, r); fs.mkdirSync(path.dirname(t), { recursive: true }); fs.copyFileSync(path.join(src, r), t); }
for (const r of del) fs.rmSync(path.join(dst, r));
// 학원 정보로 제목·규칙(관리자 이메일)을 다시 채운다. 새 index.html·rules 틀에 학원 값이 들어간다
execFileSync(process.execPath, [path.join(dst, "tools/apply.mjs"), path.join(dst, "academy.json")], { stdio: "inherit" });
console.log("\n올렸어요. 다음: firebase deploy --only hosting,firestore --project <아이디> 뒤 실제 주소에서 /admin 과 /app 을 열어 본다.");
