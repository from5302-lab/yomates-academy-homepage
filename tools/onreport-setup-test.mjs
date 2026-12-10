#!/usr/bin/env node
// onreport/setup.mjs 시험(메이트용). 가짜 Firebase 도구와 127.0.0.1 서버만 쓴다. 실제 Firebase·구글에는 아무것도 보내지 않는다.
//   node tools/onreport-setup-test.mjs
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import http from "node:http";
import { spawn } from "node:child_process"; import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), W = fs.mkdtempSync(path.join(os.tmpdir(), "zz onreport 시험-")); // 띄어쓰기·한글 폴더
const HOME = path.join(W, "firebase-sites"), FAKE = path.join(W, "fake.cjs"), SF = path.join(W, "cloud.json");
fs.writeFileSync(FAKE, `
const fs=require("fs"),path=require("path"),F=${JSON.stringify(SF)};const c=JSON.parse(fs.readFileSync(F,"utf8"));const a=process.argv.slice(2);c.log.push(a.join(" "));
const opt=k=>{const i=a.indexOf(k);return i<0?"":a[i+1]};const id=opt("--project");const end=(ok,r)=>{fs.writeFileSync(F,JSON.stringify(c));if(a.includes("--json"))console.log("안내 줄\\n"+JSON.stringify(ok?{status:"success",result:r}:{status:"error",error:r}));else console.log(ok?"done":r);process.exit(ok?0:1)};
const P=c.projects[id];
switch(a[0]){
case "login:list":return end(true,c.accounts.map(e=>({user:{email:e},tokens:{refresh_token:"zzSECRET"}})));
case "projects:list":return end(true,Object.entries(c.projects).filter(([k,p])=>p.owner===opt("--account")&&p.fb).map(([k])=>({projectId:k})));
case "projects:create":{const n=a[1];if(c.projects[n])return end(false,"Failed to create project because there is already a project with ID "+n+" already exists");c.projects[n]={owner:opt("--account"),fb:c.tos,apps:[],dbs:[],wait:2};return c.tos?end(true,{}):end(false,"Failed to add Firebase to Google Cloud Platform project because your account has not accepted the Firebase Terms of Service.")}
case "projects:addfirebase":if(!c.tos)return end(false,"Failed to add Firebase to project, has not accepted the Firebase Terms of Service");c.projects[a[1]].fb=true;return end(true,{});
case "apps:list":return end(true,P.apps);
case "apps:create":P.apps.push({appId:"zzapp"});return end(true,P.apps[0]);
case "apps:sdkconfig":return end(true,{sdkConfig:{projectId:id,apiKey:"zzkey",appId:"zzapp",authDomain:id+".firebaseapp.com"}});
case "firestore:databases:list":return P.dbs.length||P.wait<2?end(true,P.dbs):end(false,"Cloud Firestore API has not been used in project");
case "firestore:databases:create":if(P.wait-->0)return end(false,"API is being enabled");P.dbs.push({name:"projects/"+id+"/databases/(default)",loc:opt("--location")});return end(true,{});
case "hosting:sites:list":return end(true,{sites:[{type:"DEFAULT_SITE",defaultUrl:"https://"+id+".web.app"}]});
case "deploy":if(opt("--only")==="auth"){const j=JSON.parse(fs.readFileSync(opt("--config"),"utf8"));if(!c.authCli)return end(false,"auth failed");P.google=j.auth.providers.googleSignIn.supportEmail;return end(true)}
 P.dir=process.cwd();P.deploys=(P.deploys||0)+1;P.rules=fs.readFileSync("firestore.rules","utf8");return end(true);
}end(false,"모르는 명령 "+a[0]);`);
const cloud = () => JSON.parse(fs.readFileSync(SF, "utf8")), put = f => { const c = cloud(); f(c); fs.writeFileSync(SF, JSON.stringify(c)); };
fs.writeFileSync(SF, JSON.stringify({ accounts: [], tos: false, authCli: true, projects: {}, log: [] }));
let ID = "", leak = false; // 가짜 실제 주소: 배포한 폴더를 그대로 보여 준다
const srv = http.createServer((q, s) => {
  const c = cloud(), P = c.projects[ID] || {}, u = q.url.split("?")[0], end = (n, t = "") => { s.writeHead(n); s.end(t); };
  if (u.startsWith("/v1/accounts")) return P.google ? end(200, '{"authUri":"x"}') : end(400, "{}");
  if (u.startsWith("/v1/projects")) return !P.rules ? end(404) : /site\/config$/.test(u) ? end(404) : end(leak ? 200 : 403);
  if (!P.dir) return end(P.used ? 200 : 404);
  if (u.split("/").some(x => x.startsWith("."))) return end(404);
  const f = path.join(P.dir, "public", u.endsWith("/") ? u + "index.html" : u); fs.existsSync(f) && fs.statSync(f).isFile() ? end(200, fs.readFileSync(f)) : end(404);
});
await new Promise(r => srv.listen(0, "127.0.0.1", r)); const B = `http://127.0.0.1:${srv.address().port}`;
const run = (...a) => new Promise(r => { const i = a.indexOf("--id"); if (i > 0) ID = a[i + 1];
  const p = spawn(process.execPath, [path.join(root, "onreport/setup.mjs"), ...a], { env: { ...process.env, ONREPORT_HOME: HOME, ONREPORT_FIREBASE_JS: FAKE, ONREPORT_TEMPLATE: root, ONREPORT_WAIT: "0.001", ONREPORT_SITE: B, ONREPORT_FS: B, ONREPORT_IDT: B, ONREPORT_NO_OPEN: "1" } });
  let t = ""; p.stdout.on("data", d => t += d); p.stderr.on("data", d => t += d); p.on("close", c => r({ c, t })); });
let good = 0, bad = 0; const ck = (n, c, m = "") => { c ? good++ : bad++; console.log(`${c ? "통과" : "실패"} ${n}${c ? "" : " · " + m}`); };
const I = (id, ...x) => run("install", "--id", id, "--name", "zz수학 \"시험\" & 학원", "--site", "https://zz.example.com/?a=1&b=2", ...x);
try {
  let r = await run("check"); ck("로그인 전이면 멈추고 login 안내", r.c === 1 && /setup\.mjs login/.test(r.t), r.t);
  r = await run("login"); ck("로그인 창 파일(띄어쓰기 경로 따옴표)", r.c === 0 && fs.readFileSync(path.join(HOME, ".tools/login.command"), "utf8").includes(`"${FAKE}" login\n`), r.t);
  put(c => c.accounts = ["zzowner@example.com", "zzother@example.com"]);
  r = await run("check"); ck("check가 계정만 보이고 토큰은 안 보임", r.c === 0 && /zzowner@/.test(r.t) && !/zzSECRET/.test(r.t), r.t);
  r = await I("Bad_ID"); ck("주소 이름 규칙", r.c === 1 && !fs.existsSync(path.join(HOME, "Bad_ID")));
  r = await run("install", "--id", "zz-noname", "--name", "zz"); ck("원래 홈페이지 주소 없으면 멈춤", r.c === 1 && /원래 홈페이지/.test(r.t), r.t);
  r = await I("zz-academy"); ck("계정이 둘이면 묻게 멈춤", r.c === 1 && /--account/.test(r.t) && !cloud().projects["zz-academy"], r.t);
  const ACC = ["--account", "zzowner@example.com"];
  r = await I("zz-academy", ...ACC); ck("약관 동의 전: 안내하고 멈춤", r.c === 1 && /약관/.test(r.t) && /forceCheckTos/.test(r.t), r.t);
  put(c => c.tos = true);
  r = await I("zz-academy", ...ACC); const D = path.join(HOME, "zz-academy"), P = cloud().projects["zz-academy"];
  ck("같은 명령을 다시 돌리면 끝까지 됨", r.c === 0 && /확인 9\/9 모두 됨/.test(r.t), r.t);
  ck("데이터베이스는 서울 하나", P.dbs.length === 1 && P.dbs[0].loc === "asia-northeast3");
  ck("구글 로그인을 원장님 이메일로 켬", P.google === "zzowner@example.com" && !fs.existsSync(path.join(D, "firebase.auth.json")));
  ck("규칙에 관리자 이메일, 공개 파일엔 없음", P.rules.includes("'zzowner@example.com'") && !fs.readFileSync(path.join(D, "public/academy.json"), "utf8").includes("zzowner"));
  ck("첫 주소 넘김 줄(& 그대로 안전하게)", fs.readFileSync(path.join(D, "public/index.html"), "utf8").includes('content="0; url=https://zz.example.com/?a=1&amp;b=2"'));
  ck("예시 학원 이름이 남지 않음", !/한빛/.test(fs.readFileSync(path.join(D, "public/index.html"), "utf8") + fs.readFileSync(path.join(D, "public/academy.json"), "utf8")));
  ck("받은 폴더에 .git 없음", !fs.existsSync(path.join(D, ".git")));
  const log = cloud().log; ck("프로젝트 명령마다 --account, 다른 계정은 안 씀", log.filter(l => !l.startsWith("login:list")).every(l => l.includes("--account zzowner@example.com")), log.find(l => !l.startsWith("login") && !l.includes("--account")));
  r = await run("install", "--id", "zz-academy"); const P2 = cloud().projects["zz-academy"]; ck("다시 돌려도 새로 안 만듦(값은 기억)", r.c === 0 && P2.apps.length === 1 && P2.dbs.length === 1 && cloud().log.filter(l => l.startsWith("projects:create zz-academy")).length === 1, r.t);
  put(c => c.projects["zz-inuse"] = { owner: "zzowner@example.com", fb: true, apps: [{ appId: "other" }], dbs: [{ name: "projects/zz-inuse/databases/(default)" }], used: true, wait: 0 });
  r = await I("zz-inuse", ...ACC); ck("원장님이 쓰던 프로젝트는 손대지 않음", r.c === 1 && /이미 쓰고 있는/.test(r.t) && !cloud().projects["zz-inuse"].deploys && !fs.existsSync(path.join(HOME, "zz-inuse")), r.t);
  put(c => c.projects["zz-web"] = { owner: "zzowner@example.com", fb: true, apps: [], dbs: [], used: true, wait: 0 });
  r = await I("zz-web", ...ACC); ck("사이트만 올라가 있는 프로젝트도 손대지 않음", r.c === 1 && !cloud().projects["zz-web"].deploys, r.t);
  put(c => c.projects["zz-empty"] = { owner: "zzowner@example.com", fb: true, apps: [], dbs: [], wait: 2 });
  r = await I("zz-empty", ...ACC); ck("콘솔에서 만든 빈 프로젝트는 씀", r.c === 0 && cloud().projects["zz-empty"].deploys === 1, r.t);
  put(c => c.projects["zz-taken"] = { owner: "someone@example.com", fb: true, apps: [], dbs: [], wait: 0 });
  r = await I("zz-taken", ...ACC); ck("남이 쓰는 이름이면 다른 이름 안내", r.c === 1 && /이미 누가 쓰는/.test(r.t), r.t);
  fs.mkdirSync(path.join(HOME, "zz-folder"), { recursive: true }); fs.writeFileSync(path.join(HOME, "zz-folder/a.txt"), "x");
  r = await I("zz-folder", ...ACC); ck("다른 작업이 있는 폴더는 덮지 않음", r.c === 1 && !cloud().projects["zz-folder"], r.t);
  put(c => c.authCli = false);
  r = await I("zz-console", ...ACC); ck("구글 로그인이 명령으로 안 켜지면 콘솔 안내", r.c === 1 && /확인 8\/9/.test(r.t) && /authentication\/providers/.test(r.t), r.t);
  put(c => c.projects["zz-console"].google = "x"); r = await run("verify", "--id", "zz-console"); ck("콘솔에서 켠 뒤 verify 9/9", r.c === 0 && /9\/9/.test(r.t), r.t);
  leak = true; r = await run("verify", "--id", "zz-console"); ck("학생 기록이 밖에서 읽히면 실패로 알림", r.c === 1 && /안 됨 로그인 없이 학생 기록/.test(r.t), r.t); leak = false;
  fs.writeFileSync(path.join(D, "public/app/BUILD.json"), '{"onReport":"old"}'); fs.writeFileSync(path.join(D, "public/app/assets/zz-old.js"), "x"); const cf = fs.readFileSync(path.join(D, "public/firebase-config.json"), "utf8"), aj = fs.readFileSync(path.join(D, "academy.json"), "utf8");
  r = await run("update", "--id", "zz-academy"); ck("update: 새 판으로, 학원 값·설정 그대로", r.c === 0 && !fs.existsSync(path.join(D, "public/app/assets/zz-old.js")) && cf === fs.readFileSync(path.join(D, "public/firebase-config.json"), "utf8") && aj === fs.readFileSync(path.join(D, "academy.json"), "utf8"), r.t);
} finally { srv.close(); fs.rmSync(W, { recursive: true, force: true }); }
console.log(`통과 ${good} · 실패 ${bad}`); process.exit(bad ? 1 : 0);
