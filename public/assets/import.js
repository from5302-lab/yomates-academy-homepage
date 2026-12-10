// 온리포트 기록 불러오기와 대조 (2026-12-10 Dival)
// 온리포트에서 뽑은 파일(format onreport-academy-export, v 1)을 원장님 브라우저에서 이 학원 Firebase에 넣는다. 서버 없음.
// 순서: 파일 확인(sha256) → 지금 있는 기록과 대조(읽기만) → 다른 것만 쓰기 → 서버에서 다시 읽어 전부 대조.
// 중간에 끊기면 같은 파일로 다시 하면 된다. 이미 같은 기록은 건너뛴다. 문서를 지우는 일은 없다.
import * as D from "./core.js";
const { esc } = D;

const MIRRORS = ["publicReports", "publicFamilies", "publicTemplates", "publicNotices"];
const NAMES = { academies: "학원 정보", students: "학생", classes: "반", lessonLogs: "수업일지", commonLogs: "반 공통 수업내용", books: "교재", bookRanges: "학습·시험 범위", templates: "리포트 구성", events: "일정", exams: "시험", submissions: "시험 응시", examScores: "성적", consultLogs: "상담 기록", studentNotes: "학생 메모", levelTests: "레벨테스트", publicReports: "학부모 리포트", publicFamilies: "형제·묶음 링크", publicTemplates: "리포트 디자인", publicNotices: "학부모 공지" };
const DAY_WRITES = 18000; // Spark 하루 쓰기 2만 건에서 여유를 뺀 값
const colOf = p => p.slice(0, p.lastIndexOf("/"));
const idOf = p => p.slice(p.lastIndexOf("/") + 1);
const nameOf = p => { const k = idOf(colOf(p)) || colOf(p); return NAMES[k] || k; };
const bad = t => Object.assign(new Error(t), { user: true });

/* ---------- 파일 → 이 학원에 넣을 모양 ---------- */
export async function parseFile(text) {
  let f; try { f = JSON.parse(text); } catch (e) { throw bad("파일을 읽지 못했어요. 온리포트에서 뽑은 기록 파일인지 봐 주세요."); }
  if (!f || f.format !== "onreport-academy-export" || f.v !== 1 || !Array.isArray(f.docs) || !f.source || !f.source.academyId) throw bad("온리포트에서 뽑은 기록 파일이 아니에요.");
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(f.docs)));
  if ([...new Uint8Array(h)].map(b => b.toString(16).padStart(2, "0")).join("") !== f.sha256) throw bad("파일 내용이 뽑을 때와 달라요. 중간에 바뀌었거나 덜 받은 파일이에요.");
  return f;
}
export function convert(f, uid) {
  const aid = f.source.academyId;
  const root = f.docs.find(d => d.path === "academies/" + aid);
  if (!root) throw bad("파일에 학원 정보가 없어요.");
  const owner = root.data.ownerUid || "";
  const doc0 = id => id === aid ? "main" : id.startsWith(aid + "__") ? "main" + id.slice(aid.length) : null;
  const path = p => {
    const s = p.split("/");
    if (s.length % 2 || s.some(x => !x)) return null;
    if (s[0] === "academies") return s[1] === aid ? ["academies", "main", ...s.slice(2)].join("/") : null;
    if (s.length !== 2 || !MIRRORS.includes(s[0])) return null;
    if (s[0] === "publicReports" || s[0] === "publicFamilies") return p;
    return doc0(s[1]) && (s[0] !== "publicNotices" || s[1] === aid) ? s[0] + "/" + doc0(s[1]) : null;
  };
  // 바꾸는 값은 세 가지뿐: 학원 id(academyId·templateRef), 옛 원장 계정 → 지금 로그인한 계정, 문서 참조 경로
  const val = (v, k) => {
    if (typeof v === "string") {
      if (k === "academyId" || k === "templateRef") return doc0(v) || v;
      return owner && v === owner ? uid : v;
    }
    if (v === null || typeof v !== "object") return v;
    if (Array.isArray(v)) return v.map(x => val(x, k));
    if (typeof v.$ref === "string") return { $ref: path(v.$ref) || v.$ref };
    if (special(v)) return v;
    return Object.fromEntries(Object.entries(v).map(([a, b]) => [a, val(b, a)]));
  };
  const seen = new Set();
  return f.docs.map(d => {
    const p = path(d.path);
    const other = /^public(Reports|Families)\//.test(d.path) && d.data.academyId !== aid;
    if (!p || other || seen.has(p)) throw bad("파일에 이 학원 것이 아닌 기록이 섞여 있어요. 넣지 않았어요.");
    seen.add(p);
    return { path: p, data: val(d.data, "") };
  });
}
const special = v => { const k = Object.keys(v); return k.length === 1 && ["$ts", "$ref", "$geo", "$bytes", "$num"].includes(k[0]); };

/* ---------- 값 표기: 내보내기(academy-export.mjs)와 같게 ---------- */
function dec(v, F, db) {
  if (v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map(x => dec(x, F, db));
  if (special(v)) {
    if (v.$ts) return new F.Timestamp(v.$ts[0], v.$ts[1]);
    if (v.$ref) return F.doc(db, v.$ref);
    if (v.$geo) return new F.GeoPoint(v.$geo[0], v.$geo[1]);
    if (v.$num) return Number(v.$num);
    return F.Bytes.fromBase64String(v.$bytes);
  }
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, dec(x, F, db)]));
}
function enc(v, F) {
  if (typeof v === "number" && !Number.isFinite(v)) return { $num: String(v) };
  if (v === null || typeof v !== "object") return v;
  if (v instanceof F.Timestamp) return { $ts: [v.seconds, v.nanoseconds] };
  if (v instanceof F.DocumentReference) return { $ref: v.path };
  if (v instanceof F.GeoPoint) return { $geo: [v.latitude, v.longitude] };
  if (v instanceof F.Bytes) return { $bytes: v.toBase64() };
  if (Array.isArray(v)) return v.map(x => enc(x, F));
  const o = {}; for (const k of Object.keys(v).sort()) o[k] = enc(v[k], F); return o;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* ---------- 대조 (늘 서버에서 읽는다) ---------- */
export async function compare(docs) {
  const { F, db } = D.sdk();
  const now = new Map(), cols = [...new Set(docs.map(d => colOf(d.path)))];
  for (const c of cols) {
    // 학원 문서는 하나뿐이고, 디자인·공지는 목록 읽기가 막혀 있어 한 건씩 읽는다
    if (["academies", "publicTemplates", "publicNotices"].includes(c)) {
      for (const d of docs.filter(d => colOf(d.path) === c)) { const s = await F.getDocFromServer(F.doc(db, d.path)); if (s.exists()) now.set(d.path, enc(s.data(), F)); }
    } else (await F.getDocsFromServer(F.collection(db, c))).forEach(s => now.set(s.ref.path, enc(s.data(), F)));
  }
  const r = { same: [], add: [], diff: [], extra: [], now };
  for (const d of docs) { const n = now.get(d.path); (!n ? r.add : same(n, d.data) ? r.same : r.diff).push(d); }
  const want = new Set(docs.map(d => d.path));
  r.extra = [...now.keys()].filter(p => !want.has(p));
  return r;
}

/* ---------- 쓰기 (다른 것만, 묶음마다 200건·3MB 안) ---------- */
export async function write(docs, tick = () => {}) {
  const { F, db } = D.sdk();
  let b = F.writeBatch(db), n = 0, size = 0, done = 0;
  const flush = async () => { if (!n) return; await b.commit(); done += n; tick(done, docs.length); b = F.writeBatch(db); n = size = 0; };
  for (const d of docs) {
    const s = new TextEncoder().encode(JSON.stringify(d.data)).length;
    if (n && (n >= 200 || size + s > 3e6)) await flush();
    b.set(F.doc(db, d.path), dec(d.data, F, db)); n++; size += s;
  }
  await flush();
}
// /app을 먼저 열었으면 '기본' 리포트 구성이 저절로 하나 생겨 있다. 기본이 둘이면 새 일지가 엉뚱한 구성으로 열려서, 불러온 쪽만 기본으로 둔다
const twinDefaults = (docs, r) => docs.some(d => colOf(d.path) === "academies/main/templates" && d.data.isDefault === true)
  ? r.extra.filter(p => colOf(p) === "academies/main/templates" && r.now.get(p).isDefault === true) : [];
async function fixDefaults(paths) { const { F, db } = D.sdk(); for (const p of paths) await F.updateDoc(F.doc(db, p), { isDefault: false }); }

/* ---------- 화면: 홈페이지 정보 탭 맨 아래 ---------- */
let busy = false;
addEventListener("beforeunload", e => { if (busy) e.preventDefault(); });
export function mount(el, onDone = () => {}) {
  const st = { docs: null, r: null, src: null };
  const body = h => { el.querySelector("#impB").innerHTML = h; };
  el.innerHTML = `<section class="card panel imp"><div class="ph"><h2>온리포트 기록 불러오기</h2><button type="button" class="btn sm" id="impPick">기록 파일 선택</button></div>
<input type="file" accept=".json,application/json" id="impF" hidden>
<p class="small muted pl">온리포트에서 쓰던 학생·수업일지·학부모 리포트를 이 홈페이지로 옮겨요.
파일을 선택하면 먼저 확인만 하고, 단추를 눌러야 들어가요.</p><div id="impB" aria-live="polite"></div></section>`;
  const pick = el.querySelector("#impPick"), file = el.querySelector("#impF");
  const run = async (t, fn) => {
    if (busy) return; busy = true; pick.disabled = true; body(`<p class="note" id="impS">${t}</p>`);
    try { await fn(); } catch (e) {
      const c = String(e.code || "");
      body(`<p class="note warnish" id="impE">${esc(e.user ? e.message : c.includes("resource-exhausted") ? "오늘 무료 사용량을 다 썼어요. 내일 같은 파일로 다시 하면 이어서 들어가요." : c.includes("permission") ? "권한이 없어 멈췄어요. 관리자 계정인지 봐 주세요." : "중간에 멈췄어요. 인터넷을 확인하고 같은 파일을 다시 선택하면 이어서 들어가요.")}</p>`);
    } finally { busy = false; pick.disabled = false; file.value = ""; }
  };
  pick.onclick = () => file.click();
  file.onchange = () => { const f = file.files[0]; if (f) run("파일을 확인하고 있어요", async () => {
    const x = await parseFile(await f.text());
    st.src = x.source; st.docs = convert(x, D.sdk().uid); st.r = await compare(st.docs); before();
  }); };
  const table = (r, after) => {
    const rows = {}; const add = (l, k) => l.forEach(d => { const n = nameOf(d.path || d); (rows[n] = rows[n] || { file: 0, same: 0, add: 0, diff: 0, extra: 0 })[k]++; if (k !== "extra") rows[n].file++; });
    ["same", "add", "diff", "extra"].forEach(k => add(r[k], k));
    const cols = after ? [["file", "파일"], ["same", "같음"], ["miss", "다름"], ["extra", "여기만"]] : [["file", "파일"], ["add", "새로 넣음"], ["diff", "내용 다름"], ["same", "이미 같음"], ["extra", "여기만"]];
    return `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>기록</th>${cols.map(c => `<th class="r">${c[1]}</th>`).join("")}</tr></thead><tbody>${Object.entries(rows).map(([n, v]) => `<tr data-k="${esc(n)}"><td>${esc(n)}</td>${cols.map(c => `<td class="r num">${c[0] === "miss" ? v.add + v.diff : v[c[0]]}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  };
  function before() {
    const { r, docs, src } = st, root = docs.find(d => d.path === "academies/main").data, todo = r.add.length + r.diff.length;
    // /app을 한 번 열면 저절로 생기는 학원 문서(아래 다섯 칸뿐일 때)와 디자인 사본은 덮어쓰기 확인에서 뺀다
    const auto = Object.keys(r.now.get("academies/main") || {}).every(k => ["name", "plan", "ownerUid", "createdAt", "v2"].includes(k));
    const over = r.diff.filter(d => !(d.path === "academies/main" && auto) && colOf(d.path) !== "publicTemplates"), twin = twinDefaults(docs, r).length;
    body(`<p class="imp-t"><b>${esc(root.name || "이름 없는 학원")}</b> · ${esc(D.ymd(src.exportedAt))}에 뽑은 파일 · 기록 ${docs.length}개</p>${table(r)}
${todo > DAY_WRITES ? `<p class="note warnish">기록이 많아 하루 무료 사용량을 넘어요. 오늘 ${DAY_WRITES.toLocaleString("ko-KR")}개까지 넣고, 내일 같은 파일로 이어서 해요.</p>` : ""}
${over.length ? `<label class="imp-c"><input type="checkbox" id="impOk"><span>여기서 고친 기록 ${over.length}개를 파일 내용으로 바꿔요. 바꾸면 되돌릴 수 없어요.</span></label>` : ""}
${twin ? `<p class="small muted">여기 있던 기본 리포트 구성은 남겨 두고, 불러온 구성을 기본으로 써요.</p>` : ""}
<div class="imp-a">${todo || twin ? `<button type="button" class="btn pri" id="impGo"${over.length ? " disabled" : ""}>기록 ${todo}개 불러오기</button>` : `<p class="note" id="impDone">파일과 이 홈페이지의 기록이 모두 같아요.</p>`}</div>`);
    const ok = el.querySelector("#impOk"), go = el.querySelector("#impGo");
    if (ok) ok.onchange = () => { go.disabled = !ok.checked; };
    if (go) go.onclick = () => run("넣고 있어요. 이 창을 닫지 마세요", async () => {
      // 확인 화면을 띄워 둔 사이 바뀐 기록을 모르고 덮지 않게 한 번 더 읽는다
      const fresh = await compare(docs), was = new Map([...r.add, ...r.diff].map(d => [d.path, r.now.get(d.path)]));
      if ([...fresh.add, ...fresh.diff].some(d => !was.has(d.path) || !same(was.get(d.path) ?? null, fresh.now.get(d.path) ?? null))) { st.r = fresh; before(); el.querySelector("#impB").insertAdjacentHTML("afterbegin", `<p class="note warnish" id="impN">그사이 기록이 바뀌었어요. 아래 표를 다시 확인해 주세요.</p>`); return; }
      const all = [...fresh.add, ...fresh.diff].slice(0, DAY_WRITES);
      await write(all, (a, b) => { const s = el.querySelector("#impS"); if (s) s.textContent = `${b}개 중 ${a}개 넣었어요. 이 창을 닫지 마세요`; });
      await fixDefaults(twinDefaults(docs, fresh));
      const s = el.querySelector("#impS"); if (s) s.textContent = "다시 읽어 파일과 맞춰 보고 있어요";
      st.r = await compare(docs); after(); Promise.resolve(onDone()).catch(() => {});
    });
  }
  function after() {
    const { r, docs } = st, miss = [...r.add, ...r.diff];
    const short = docs.filter(d => /^public(Reports|Families)\//.test(d.path) && idOf(d.path).length < 20).length;
    const links = docs.filter(d => d.path.startsWith("publicReports/")).length;
    body(`<p class="note${miss.length ? " warnish" : ""}" id="impDone">${miss.length ? `${docs.length}개 중 ${miss.length}개가 파일과 달라요. 같은 파일을 다시 선택해 주세요.` : `${docs.length}개를 다시 읽어 파일과 맞춰 봤어요. 모두 같아요.`}</p>${table(r, true)}
${miss.length ? `<ul class="mini">${miss.slice(0, 20).map(d => `<li><span>${esc(nameOf(d.path))}</span><em class="muted">${esc(idOf(d.path))}</em></li>`).join("")}</ul>` : ""}
<p class="small muted pl">${links ? `학부모 리포트 주소가 바뀌어요. '한눈에'의 리포트 링크 문자 CSV로 새 주소를 보내 주세요.\n` : ""}${short ? `링크 ${short}개는 옛 방식이라 열리지 않아요. 수업·리포트에서 링크를 새로 만들어 주세요.\n` : ""}사진은 온리포트에 있는 원본을 그대로 보여 줘요. 온리포트 학원을 지우면 사진도 안 보여요.
기록 파일에는 학생 정보가 들어 있어요. 확인이 끝나면 컴퓨터에서 지워 주세요.</p>
${miss.length ? "" : `<div class="imp-a"><a class="btn pri" href="/app/">수업·리포트 열기</a></div>`}`);
  }
}
