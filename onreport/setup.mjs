#!/usr/bin/env node
// 온리포트 학원판 설치 도구. 원장님 컴퓨터에서 요메이트 팀원이 돌린다. 맥·윈도우 공통, Node만 있으면 된다(git 필요 없음).
//   node setup.mjs check                     도구와 구글 로그인 확인(없는 도구는 ~/firebase-sites/.tools 에만 받음)
//   node setup.mjs login                     원장님이 로그인할 창 열기
//   node setup.mjs install --id 아이디 --name "학원 이름" --site https://원래홈페이지 [--admin 이메일,이메일] [--pay] [--color #RRGGBB] [--account 로그인 이메일]
//   node setup.mjs verify --id 아이디        실제 주소 확인(읽기만)
//   node setup.mjs update --id 아이디        새 판으로 올리기(기록·학원 정보는 그대로)
// 중간에 멈추면 같은 명령을 다시 돌린다. 끝난 단계는 건너뛴다. 이미 쓰고 있는 다른 프로젝트에는 손대지 않는다.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { spawn, spawnSync } from "node:child_process";

const REPO = "from5302-lab/yomates-academy-homepage", REF = "onreport"; // 리허설까지 끝난 판만 올리는 가지
const WIN = process.platform === "win32";
const HOME = process.env.ONREPORT_HOME || path.join(os.homedir(), "firebase-sites"), TOOLS = path.join(HOME, ".tools");
const [cmd, ...rest] = process.argv.slice(2);
const A = {};
for (let i = 0; i < rest.length; i++) if (rest[i].startsWith("--")) A[rest[i].slice(2)] = rest[i + 1] === undefined || rest[i + 1].startsWith("--") ? true : rest[++i];

const say = t => console.log(t);
const ok = t => say("됨    " + t);
const stop = (t, next = "") => { say("멈춤  " + t); if (next) say("다음: " + next); process.exit(1); };
const sleep = s => new Promise(r => setTimeout(r, s * 1000 * (+process.env.ONREPORT_WAIT || 1)));
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };

/* ---------- Firebase 도구 ---------- */
const jsIn = root => path.join(root, "firebase-tools", "lib", "bin", "firebase.js");
const npm = args => spawnSync(WIN ? "npm.cmd" : "npm", args, { encoding: "utf8", shell: WIN, cwd: fs.existsSync(TOOLS) ? TOOLS : undefined });
const major = js => +((readJson(path.join(path.dirname(js), "..", "..", "package.json")) || {}).version || "0").split(".")[0];
let FJ = "";
function findTool(install) {
  if (process.env.ONREPORT_FIREBASE_JS) return FJ = process.env.ONREPORT_FIREBASE_JS; // 시험용
  const mine = jsIn(path.join(TOOLS, "node_modules"));
  const g = String(npm(["root", "-g"]).stdout || "").trim();
  for (const js of [mine, g && jsIn(g)]) if (js && fs.existsSync(js) && major(js) >= 15) return FJ = js;
  if (!install) stop("Firebase 도구가 없어요.", "node setup.mjs check");
  say("Firebase 도구를 받고 있어요(2~5분).");
  fs.mkdirSync(TOOLS, { recursive: true });
  if (!fs.existsSync(path.join(TOOLS, "package.json"))) fs.writeFileSync(path.join(TOOLS, "package.json"), '{ "private": true }\n');
  const r = npm(["install", "firebase-tools@15", "--no-audit", "--no-fund"]);
  if (r.status || !fs.existsSync(mine)) stop("Firebase 도구를 받지 못했어요.\n" + String(r.stderr || r.error || "").slice(-600), "인터넷을 확인하고 같은 명령을 다시 돌린다.");
  return FJ = mine;
}
// 다른 로그인(서비스 계정·토큰)이 섞이지 않게 환경값을 빼고, 늘 원장님 계정과 이 프로젝트를 적어서 부른다
const env = { ...process.env }; for (const k of ["FIREBASE_TOKEN", "GOOGLE_APPLICATION_CREDENTIALS", "FIRESTORE_EMULATOR_HOST", "FIREBASE_AUTH_EMULATOR_HOST"]) delete env[k];
let ACC = "";
function fb(args, { cwd, live } = {}) {
  const a = [FJ, ...args, ...(ACC ? ["--account", ACC] : []), "--non-interactive", ...(live ? [] : ["--json"])];
  const r = spawnSync(process.execPath, a, { encoding: "utf8", env, cwd: cwd || os.homedir(), maxBuffer: 64e6, timeout: 600000 });
  const text = (r.stdout || "") + (r.stderr || "");
  if (live) return { ok: r.status === 0, text };
  let j = null; const s = String(r.stdout || ""); const at = s.indexOf("{"); if (at >= 0) try { j = JSON.parse(s.slice(at)); } catch {}
  return { ok: r.status === 0 && !!j && j.status === "success", result: j && j.result, text: (j && j.error && (j.error.message || String(j.error))) || text };
}
function accounts() {
  const r = fb(["login:list"]);
  return (Array.isArray(r.result) ? r.result : []).map(x => x && x.user && x.user.email).filter(Boolean);
}
function pickAccount(saved) {
  const list = accounts();
  if (!list.length) stop("아직 구글 로그인을 안 했어요.", "node setup.mjs login 을 돌려 창을 열고, 원장님께 로그인을 부탁한다.");
  const want = A.account || saved || (list.length === 1 ? list[0] : "");
  if (!want) stop(`이 컴퓨터에 로그인한 구글 계정이 ${list.length}개예요: ${list.join(", ")}`, "원장님께 어느 계정인지 묻고 --account 이메일 을 붙인다.");
  if (!list.includes(want)) stop(`${want} 계정은 아직 로그인하지 않았어요.`, "node setup.mjs login");
  return ACC = want;
}

/* ---------- 템플릿 받기 (git 없이) ---------- */
async function template(dir) {
  const put = (rel, buf) => { const t = path.join(dir, rel); fs.mkdirSync(path.dirname(t), { recursive: true }); fs.writeFileSync(t, buf); };
  let n = 0;
  if (process.env.ONREPORT_TEMPLATE) { // 시험용: 컴퓨터 안의 템플릿 폴더
    fs.cpSync(process.env.ONREPORT_TEMPLATE, dir, { recursive: true, filter: s => !/[\\/](\.git|node_modules)([\\/]|$)/.test(s.slice(process.env.ONREPORT_TEMPLATE.length)) }); n = 99;
  } else {
    const r = await fetch(`https://codeload.github.com/${REPO}/tar.gz/refs/heads/${REF}`).catch(() => null);
    if (!r || !r.ok) stop("학원판 파일을 받지 못했어요" + (r ? ` (${r.status})` : "") + ".", "인터넷을 확인하고 같은 명령을 다시 돌린다.");
    const b = zlib.gunzipSync(Buffer.from(await r.arrayBuffer())); let long = "";
    const str = (o, l) => { const s = b.subarray(o, o + l); const z = s.indexOf(0); return s.subarray(0, z < 0 ? l : z).toString("utf8"); };
    for (let o = 0; o + 512 <= b.length && b[o];) {
      const size = parseInt(str(o + 124, 12).trim() || "0", 8), type = String.fromCharCode(b[o + 156] || 48), pre = str(o + 345, 155);
      const name = long || (pre ? pre + "/" : "") + str(o, 100), body = b.subarray(o + 512, o + 512 + size);
      o += 512 + Math.ceil(size / 512) * 512;
      if (type === "x") { const m = /\d+ path=([^\n]+)\n/.exec(body.toString("utf8")); long = m ? m[1] : ""; continue; }
      if (type === "g") continue;
      long = "";
      const rel = name.split("/").slice(1).join("/");
      if (type !== "0" || !rel || rel.split("/").includes("..") || path.isAbsolute(rel)) continue;
      put(rel, body); n++;
    }
  }
  for (const f of ["academy.json", "firebase.json", "firestore.rules.template", "tools/apply.mjs", "tools/update.mjs", "public/app/BUILD.json", "public/assets/import.js"])
    if (!fs.existsSync(path.join(dir, f))) stop("받은 학원판 파일이 온전하지 않아요: " + f, "같은 명령을 다시 돌린다.");
  return n;
}
const node = (args, cwd) => { const r = spawnSync(process.execPath, args, { encoding: "utf8", cwd }); if (r.status) stop((r.stderr || r.stdout || "").trim()); return r.stdout.trim(); };

/* ---------- 밖에서 보이는 것 (로그인 없이) ---------- */
const get = async (u, o) => { try { const r = await fetch(u, { redirect: "manual", cache: "no-store", ...o }); return { s: r.status, t: await r.text() }; } catch { return { s: 0, t: "" }; } };
async function googleOn(dir, id) {
  const key = (readJson(path.join(dir, "public/firebase-config.json")) || {}).apiKey;
  const r = await get(`${process.env.ONREPORT_IDT || "https://identitytoolkit.googleapis.com"}/v1/accounts:createAuthUri?key=${key}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ providerId: "google.com", continueUri: `https://${id}.firebaseapp.com/__/auth/handler` }) });
  return r.s === 200 && /"authUri"/.test(r.t);
}
const siteUrl = (id, st) => (st && st.url) || `https://${id}.web.app`;

async function verify(id) {
  const dir = path.join(HOME, id), st = readJson(path.join(dir, ".onreport.json")); if (!st) stop(`${dir} 에 설치한 기록이 없어요.`, "install 부터 한다.");
  const U = siteUrl(id, st), FS = `${process.env.ONREPORT_FS || "https://firestore.googleapis.com"}/v1/projects/${id}/databases/(default)/documents`;
  const cfg = readJson(path.join(dir, "academy.json")), build = readJson(path.join(dir, "public/app/BUILD.json"));
  const tests = [
    ["첫 주소가 원래 홈페이지로 넘어감", async () => { const r = await get(U + "/"); return r.s === 200 && r.t.includes(`url=${cfg.mainSite.replace(/&/g, "&amp;")}`); }],
    ["관리자 화면 열림", async () => (await get(U + "/admin/")).s === 200 || (await get(U + "/admin")).s === 200],
    ["수업·리포트 화면이 받은 판과 같음", async () => { const r = await get(U + "/app/BUILD.json"); return r.s === 200 && r.t.includes(build.onReport); }],
    ["이 프로젝트 설정이 올라감", async () => { const r = await get(U + "/firebase-config.json"); return r.s === 200 && r.t.includes(`"${id}"`); }],
    ["관리자 이메일이 밖에 안 보임", async () => { const r = await get(U + "/academy.json"); return r.s === 200 && !/"admins"/.test(r.t) && !cfg.admins.some(a => r.t.includes(a)); }],
    ["숨김 파일 안 올라감", async () => (await get(U + "/.git/config")).s === 404 && (await get(U + "/.onreport.json")).s === 404],
    ["로그인 없이 학생 기록을 못 읽음", async () => (await get(FS + "/academies/main/students")).s === 403 && (await get(FS + "/publicReports")).s === 403],
    ["보안 규칙이 올라감", async () => [200, 404].includes((await get(FS + "/site/config")).s)],
    ["구글 로그인 켜짐", () => googleOn(dir, id)],
  ];
  let left = tests;
  for (let i = 0; i < 7 && left.length; i++) { // 규칙은 올린 뒤 1~2분 걸린다
    if (i) { if (i === 1) say(`아직 안 된 것 ${left.length}개, 2분쯤 더 기다려요.`); await sleep(20); }
    const next = []; for (const t of left) (await t[1]()) ? ok(t[0]) : next.push(t); left = next;
    if (left.length === 1 && left[0][0] === "구글 로그인 켜짐" && i) break;
  }
  left.forEach(t => say("안 됨 " + t[0]));
  if (left.some(t => t[0] === "구글 로그인 켜짐")) say(`다음: SKILL.md 4절대로 콘솔에서 구글 로그인을 켠다 → https://console.firebase.google.com/project/${id}/authentication/providers`);
  say(left.length ? `확인 ${tests.length - left.length}/${tests.length}` : `확인 ${tests.length}/${tests.length} 모두 됨\n관리자 화면: ${U}/admin\n다음: SKILL.md 5절(원장님 첫 로그인)`);
  return !left.length;
}
async function deploy(dir, id) {
  say("올리고 있어요(1분쯤).");
  for (let i = 0; ; i++) {
    const r = fb(["deploy", "--only", "hosting,firestore", "--project", id], { cwd: dir, live: true });
    if (r.ok) break;
    if (i >= 2) stop("올리지 못했어요.\n" + r.text.slice(-900), "글을 읽고 풀고, 같은 명령을 다시 돌린다.");
    say("새 프로젝트를 준비하는 중이라 30초 뒤 다시 해요."); await sleep(30);
  }
  ok("배포");
}

/* ---------- 명령 ---------- */
if (+process.versions.node.split(".")[0] < 20) stop(`Node.js ${process.versions.node} 는 오래된 판이에요(20 이상 필요).`, "https://nodejs.org 에서 LTS를 설치한다.");

if (cmd === "check") {
  ok("Node.js " + process.versions.node);
  findTool(true); ok("Firebase 도구");
  const l = accounts(); if (!l.length) stop("구글 로그인이 아직이에요.", "node setup.mjs login 을 돌려 창을 열고, 원장님께 로그인을 부탁한다.");
  ok("구글 로그인: " + l.join(", "));
  say("다음: 원장님께 이 계정이 맞는지 묻고 install");
} else if (cmd === "login") {
  findTool(true); fs.mkdirSync(TOOLS, { recursive: true });
  const what = accounts().length ? "login:add" : "login"; // 이미 로그인한 계정은 그대로 두고 더한다
  const f = path.join(TOOLS, WIN ? "login.cmd" : "login.command");
  fs.writeFileSync(f, WIN ? `@echo off\r\nchcp 65001 >nul\r\n"${process.execPath}" "${FJ}" ${what}\r\npause\r\n` : `#!/bin/sh\n"${process.execPath}" "${FJ}" ${what}\necho\necho "이 창은 닫아도 돼요."\n`, { mode: 0o755 });
  if (!process.env.ONREPORT_NO_OPEN) spawn(WIN ? "cmd.exe" : "open", WIN ? ["/c", "start", "", f] : [f], { detached: true, stdio: "ignore" }).unref();
  ok("로그인 창을 열었어요");
  say("원장님께: 창이 질문하면 n 을 치고 엔터, 브라우저가 열리면 학원에서 쓸 구글 계정으로 로그인하고 '허용'을 눌러 주세요.\n다음: 원장님이 끝났다고 하면 node setup.mjs check");
} else if (cmd === "install") {
  const id = String(A.id || "");
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(id)) stop("--id 는 영문 소문자로 시작하고 소문자·숫자·하이픈 6~30자예요. 이 이름이 주소가 돼요.");
  const dir = path.join(HOME, id), SF = path.join(dir, ".onreport.json"), st = readJson(SF) || {};
  const name = A.name || st.name, site = A.site || st.site;
  if (!name || name === true) stop("--name \"학원 이름\" 이 필요해요.");
  if (!/^https:\/\/[^\s"'<>]+$/.test(site || "")) stop("--site 에 원래 홈페이지 주소(https://…)가 필요해요.", `홈페이지가 없는 학원은 홈페이지까지 같이 만드는 스킬을 쓴다: https://github.com/${REPO}`);
  if (A.color && !/^#[0-9a-f]{6}$/i.test(A.color)) stop("--color 는 #RRGGBB 로 적어요.");
  if (fs.existsSync(dir) && fs.readdirSync(dir).length && !st.id && !st.half) stop(`${dir} 에 다른 작업이 있어요. 덮어쓰지 않았어요.`, "--id 를 다른 이름으로 한다.");
  findTool(true); pickAccount(st.account);
  const admins = [...new Set(String(A.admin || (st.admins || []).join(",") || ACC).toLowerCase().split(",").map(s => s.trim()).filter(Boolean))];
  if (admins.some(e => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e))) stop("--admin 은 구글 이메일이에요. 여럿이면 쉼표로.");
  say(`계정 ${ACC} · 프로젝트 ${id} · 관리자 ${admins.join(", ")}`);

  // 1 프로젝트. 이미 있으면 이 도구가 만든 것이거나 완전히 빈 것일 때만 쓴다
  const pl = fb(["projects:list"]); if (!pl.ok) stop("프로젝트 목록을 읽지 못했어요.\n" + pl.text.slice(-500), "로그인이 오래됐으면 node setup.mjs login");
  const save = o => { fs.mkdirSync(dir, { recursive: true }); Object.assign(st, o); fs.writeFileSync(SF, JSON.stringify(st, null, 1)); };
  const has = (pl.result || []).some(p => p.projectId === id);
  const dbs = () => { const r = fb(["firestore:databases:list", "--project", id]); return { off: !r.ok && /has not been used|is disabled|SERVICE_DISABLED/i.test(r.text), ok: r.ok, list: Array.isArray(r.result) ? r.result : [], text: r.text }; };
  if (!has) {
    // 약관 동의 전이면 구글 프로젝트만 생기고 Firebase가 안 붙은 채 멈춘다(half). 다시 돌리면 붙이기만 한다. 보이는 이름은 4~30자 제한이 있어 아이디를 그대로 쓴다
    const r = st.half === id ? fb(["projects:addfirebase", id]) : fb(["projects:create", id, "--display-name", id]);
    if (!r.ok) {
      if (/Failed to add Firebase/i.test(r.text)) save({ half: id, account: ACC });
      if (/Terms of Service|forceCheckTos|\bTOS\b/i.test(r.text)) stop("이 구글 계정은 Firebase를 처음 써서 약관 동의가 필요해요.", "팀원 브라우저 말고 원장님 브라우저에서 https://console.firebase.google.com/?forceCheckTos=true 를 열어 원장님이 약관에 동의하게 하고, 같은 명령을 다시 돌린다.");
      if (/already exists|already in use|ALREADY_EXISTS/i.test(r.text)) stop(`'${id}' 는 이미 누가 쓰는 이름이에요.`, "원장님과 다른 이름을 정해 --id 를 바꾼다.");
      if (/quota|limit/i.test(r.text)) stop("이 구글 계정으로 만들 수 있는 프로젝트 수가 찼어요.", "원장님께 안 쓰는 프로젝트를 지울지, 다른 구글 계정을 쓸지 묻는다.");
      stop("프로젝트를 만들지 못했어요.\n" + r.text.slice(-700), "원장님께 https://console.firebase.google.com 에서 직접 '" + id + "' 이름으로 프로젝트를 만들어 달라고 하고(Google 애널리틱스는 끔), 같은 명령을 다시 돌린다.");
    }
    save({ id, account: ACC, half: undefined }); ok("프로젝트 만들기");
  } else if (st.id !== id && st.half !== id) {
    const d = dbs(), w = await get(`${process.env.ONREPORT_SITE || `https://${id}.web.app`}/`), ap = fb(["apps:list", "WEB", "--project", id]);
    if (!(d.ok || d.off) || !ap.ok) stop("이미 있는 프로젝트인데 비어 있는지 확인하지 못했어요. 손대지 않았어요.", "--id 를 다른 이름으로 한다.");
    if (d.list.length || w.s !== 404 || (ap.result || []).length) stop(`'${id}' 는 원장님이 이미 쓰고 있는 프로젝트예요. 손대지 않았어요.`, "--id 를 다른 이름으로 한다.");
    save({ id, account: ACC }); ok("비어 있는 프로젝트 쓰기");
  } else { save({ id, half: undefined }); ok("프로젝트(이미 있음)"); }
  save({ account: ACC, name, site, admins });

  // 2 학원판 파일과 학원 값
  if (!st.files) { const n = await template(dir); save({ files: true }); ok(`학원판 받기(${n}개 파일)`); } else ok("학원판(이미 있음)");
  const prev = readJson(path.join(dir, "academy.json")) || {};
  const color = A.color || (st.filled && prev.theme && prev.theme.palette.primary) || "#1E5BB8", pay = A.pay === true || !!(st.filled && prev.features && prev.features.pay);
  fs.writeFileSync(path.join(dir, "academy.json"), JSON.stringify({ name, mainSite: site, tagline: "", intro: "", logo: "", theme: { layout: "split", palette: { primary: color, accent: "", mode: "white" }, font: "clean", radius: "soft", density: "airy" }, features: { report: true, pay }, address: "", phone: "", classes: [], consultSlots: [], teachers: [], reviews: [], notice: {}, admins }, null, 2) + "\n");
  fs.writeFileSync(path.join(dir, ".firebaserc"), JSON.stringify({ projects: { default: id } }, null, 1) + "\n");
  say("      " + node([path.join(dir, "tools/apply.mjs")], dir)); save({ filled: true }); ok("학원 값 넣기");

  // 3 웹 앱 설정
  const CF = path.join(dir, "public/firebase-config.json");
  if ((readJson(CF) || {}).projectId !== id) {
    let apps = fb(["apps:list", "WEB", "--project", id]); let app = apps.ok && (apps.result || [])[0];
    if (!app) { const r = fb(["apps:create", "WEB", "onreport web", "--project", id]); if (!r.ok) stop("웹 앱을 등록하지 못했어요.\n" + r.text.slice(-500), "1분 뒤 같은 명령을 다시 돌린다."); app = r.result; }
    const r = fb(["apps:sdkconfig", "WEB", app.appId, "--project", id]), c = r.result && r.result.sdkConfig;
    if (!r.ok || !c || c.projectId !== id) stop("웹 앱 설정을 읽지 못했어요.\n" + r.text.slice(-500), "1분 뒤 같은 명령을 다시 돌린다.");
    fs.writeFileSync(CF, JSON.stringify(c, null, 2) + "\n");
  }
  ok("웹 앱 설정");

  // 4 데이터베이스(서울). 새 프로젝트는 기능이 켜지는 데 1~2분 걸린다
  for (let i = 0; !dbs().list.some(d => /\(default\)$/.test(d.name || "")); i++) {
    const r = fb(["firestore:databases:create", "(default)", "--location", "asia-northeast3", "--project", id]);
    if (r.ok || /already exists/i.test(r.text)) break;
    if (i >= 5) stop("데이터베이스를 만들지 못했어요.\n" + r.text.slice(-600), "2분 뒤 같은 명령을 다시 돌린다.");
    if (!i) say("데이터베이스 기능이 켜지는 중이에요(1~2분)."); await sleep(30);
  }
  ok("데이터베이스(서울)");

  // 5 배포와 주소
  await deploy(dir, id);
  const hs = fb(["hosting:sites:list", "--project", id]), list = (hs.result && hs.result.sites) || [];
  const main = list.find(s => s.type === "DEFAULT_SITE") || list[0]; save({ url: process.env.ONREPORT_SITE || (main && main.defaultUrl) || `https://${id}.web.app` });

  // 6 구글 로그인. 명령으로 켜 보고, 안 되면 콘솔 화면(SKILL.md 4절)
  if (!await googleOn(dir, id)) {
    const f = path.join(dir, "firebase.auth.json");
    fs.writeFileSync(f, JSON.stringify({ auth: { providers: { googleSignIn: { oAuthBrandDisplayName: name, supportEmail: ACC, authorizedRedirectUris: [`https://${id}.firebaseapp.com/__/auth/handler`] } } } }, null, 1));
    const r = fb(["deploy", "--only", "auth", "--config", f, "--project", id], { cwd: dir, live: true }); fs.rmSync(f);
    if (!r.ok) say("구글 로그인은 명령으로 켜지지 않았어요. 콘솔에서 켜요.\n" + r.text.trim().slice(-300));
  }
  process.exitCode = await verify(id) ? 0 : 1;
} else if (cmd === "verify") {
  process.exitCode = await verify(String(A.id || "")) ? 0 : 1;
} else if (cmd === "update") {
  const id = String(A.id || ""), dir = path.join(HOME, id), st = readJson(path.join(dir, ".onreport.json"));
  if (!id || !st) stop("이 도구로 설치한 학원이 아니에요. --id 를 확인한다.");
  findTool(true); pickAccount(st.account);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "onreport-"));
  try { await template(tmp); say(node([path.join(tmp, "tools/update.mjs"), dir, "--yes"], tmp)); } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  await deploy(dir, id); process.exitCode = await verify(id) ? 0 : 1;
} else stop("명령은 check, login, install, verify, update 예요.");
