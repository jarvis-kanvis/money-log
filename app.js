"use strict";
/* Money Log: single-page PWA, no build step. core.js has the maths, sync.js the Coach sync, this file storage and screens.
   The one rule it serves: end every month with at least what it started with. */
const APP_V = "1.1.0";
const KEY = "moneylog.v1", UIKEY = "moneylog.ui";
// Safety copies, never sent anywhere: the last good log (refreshed on every open) and anything that couldn't be read.
const BAK = "moneylog.v1.backup", BAD = "moneylog.v1.unreadable";
const today = () => dkey(new Date());
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---------------------------------------------------------------- storage
const lsGet = k => { try { return localStorage.getItem(k) } catch (e) { return null } };
const lsPut = (k, v) => { try { localStorage.setItem(k, v); return localStorage.getItem(k) === v } catch (e) { return false } };
const parse = raw => { try { const d = JSON.parse(raw); return d && typeof d === "object" && !Array.isArray(d) ? d : null } catch (e) { return null } };
const size = d => d ? (Array.isArray(d.tx) ? d.tx.length : 0) + (Array.isArray(d.owed) ? d.owed.length : 0) + (d.open ? 1 : 0) : 0;
let loadNote = "";
let S = load(), UI = parse(lsGet(UIKEY)) || {};
function load() {
  const raw = lsGet(KEY); let d = raw == null ? null : parse(raw);
  if (d) { if (size(d) && size(d) >= size(parse(lsGet(BAK)))) lsPut(BAK, raw) }
  else { // missing or damaged: set the damaged text aside and use the last good copy
    if (raw) lsPut(BAD, raw);
    d = parse(lsGet(BAK)); if (size(d)) loadNote = "Restored from this phone's own copy"; else if (raw) loadNote = "Saved data couldn't be read. A copy was kept";
  }
  return migrate(d || EMPTY());
}
function save(replacing) { // every write of the log goes through here
  const raw = lsGet(KEY), cur = raw == null ? null : parse(raw);
  if (raw && !cur) lsPut(BAD, raw);
  if (cur && Array.isArray(cur.tx) && replacing !== true) { // one action removes at most one entry; if more would vanish, something is wrong, so they stay
    ["tx", "owed"].forEach(k => { const have = new Set(S[k].map(t => t.id)), gone = (cur[k] || []).filter(t => !have.has(t.id)); if (gone.length > 1) { lsPut(BAK, raw); S[k].push(...gone) } });
    if (cur.open && !S.open) S.open = cur.open;
  }
  stamp(S, cur && migrate(cur), Date.now());
  if (!lsPut(KEY, JSON.stringify(S))) toast("Couldn't save: this phone's storage is full");
  render(); syncSoon();
}
function takeMerged(d) { // what sync worked out: stored as it is, without new times
  if (JSON.stringify(d) === JSON.stringify(S)) return;
  S = d; if (!lsPut(KEY, JSON.stringify(S))) toast("Couldn't save: this phone's storage is full");
  render();
}
function saveUI() { lsPut(UIKEY, JSON.stringify(UI)) }
addEventListener("storage", e => { // open twice: take over what the other one saved instead of writing over it
  if (e.key !== KEY || !e.newValue) return; const d = parse(e.newValue); if (d) { S = migrate(d); render() }
});
function exportBackup() {
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(S, null, 1)], { type: "application/json" })); a.download = `moneylog-${today()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
async function importBackup(file) {
  let d = null; try { d = parse(await file.text()); if (d && d.data) d = d.data } catch (e) { }
  if (!isBackup(d)) { toast("That file isn't a Money Log backup"); return }
  d = migrate(d); const was = JSON.stringify(S), count = x => `${x.tx.length} transaction${x.tx.length === 1 ? "" : "s"}`;
  const done = msg => {
    save(true); closeSheet(); const had = new Set(S.tx.concat(S.owed).map(x => x.id));
    toast(msg, ["Undo", () => { const since = k => S[k].filter(x => !had.has(x.id)), a = since("tx"), b = since("owed"); S = migrate(JSON.parse(was)); S.tx.push(...a); S.owed.push(...b); save(true) }]); // what sync brought in meanwhile stays
  };
  const replace = () => { lsPut(BAK, was); S = d; done(`Backup imported: ${count(d)}`) };
  if (!size(S)) return replace();
  openSheet(`<h2>Import this backup?</h2><p class="sub">The file has ${count(d)}. This phone has ${count(S)}.</p><button class="btn" id="imerge">Add what's missing here</button><button class="btn ghost" id="irep">Replace everything on this phone</button><button class="btn quiet" id="icancel">Keep what I have</button>`, q => {
    q("#imerge").onclick = () => { ["tx", "owed"].forEach(k => d[k].forEach(x => { if (!S[k].some(y => y.id === x.id)) S[k].push(x) })); if (!S.open) S.open = d.open; done(`Backup added. ${count(S)} now`) };
    q("#irep").onclick = replace; q("#icancel").onclick = closeSheet;
  });
}

// ---------------------------------------------------------------- shell
const ic = (d, w = 1.9) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  home: ic('<path d="M4 11.2 12 4.5l8 6.7V19a1 1 0 0 1-1 1h-4.5v-5h-5v5H5a1 1 0 0 1-1-1z"/>'), history: ic('<path d="M5 6.5h14M5 12h14M5 17.5h9"/>'), insights: ic('<path d="M5 19.5v-6M12 19.5V5M19 19.5v-9.5"/>', 2.6),
  add: ic('<path d="M12 5.5v13M5.5 12h13"/>', 2.4), gear: ic('<path d="M4 7.5h9M18 7.5h2M4 16.5h2M11 16.5h9"/><circle cx="15.5" cy="7.5" r="2.4"/><circle cx="8.5" cy="16.5" r="2.4"/>'),
  chev: '<svg class="chev" viewBox="0 0 8 14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m1 1 6 6-6 6"/></svg>', back: ic('<path d="M14.5 5 7.5 12l7 7"/>', 2.2), next: ic('<path d="m9.5 5 7 7-7 7"/>', 2.2),
  check: ic('<path d="m5.5 12.5 4.3 4.3L18.5 8"/>', 2.6), del: ic('<path d="M9 5.5h10.5a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9L3.5 12z"/><path d="m11.5 9.5 5 5M16.5 9.5l-5 5"/>'), x: ic('<path d="m6.5 6.5 11 11M17.5 6.5l-11 11"/>', 2.2), cal: ic('<path d="M5 6.5h14v13H5zM5 10.5h14M9 4v4M15 4v4"/>'),
  up: '<svg class="tri" viewBox="0 0 12 10" aria-hidden="true"><path d="M6 0l6 10H0z" fill="currentColor"/></svg>', down: '<svg class="tri" viewBox="0 0 12 10" aria-hidden="true"><path d="M6 10 0 0h12z" fill="currentColor"/></svg>'
};
const root = document.getElementById("root"), mk = (tag, cls, attrs = {}) => { const e = document.createElement(tag); e.className = cls; Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v)); return e };
const views = mk("main", "views"), tabbar = mk("nav", "tabbar", { "aria-label": "Main" }), scrim = mk("div", "scrim"), sheet = mk("div", "sheet", { role: "dialog", "aria-modal": "true" }), page = mk("div", "page", { role: "dialog", "aria-modal": "true" }), toastEl = mk("div", "toast", { role: "status" });
root.append(views, tabbar); document.body.append(scrim, page, sheet, toastEl); sheet.inert = page.inert = true;

/* Installed iOS apps can report a viewport that is too short, which leaves a strip below the tab bar. The tab bar is in normal flow, and when the
   gap is that known one the shell gets the real screen height (learned on Lift Log 7.0.2). */
function shellHeight({ standalone, sw, sh, iw, ih, sat, sab }) {
  if (!standalone || !sat || iw !== sw) return 0; // not installed, not drawn under the status bar, or not upright and full width
  const gap = sh - ih; return gap >= 0 && gap <= sat + sab + 8 ? sh : 0;
}
const probe = document.createElement("div"); probe.style.cssText = "position:fixed;top:0;left:0;width:0;visibility:hidden;pointer-events:none;box-sizing:content-box;height:var(--sat);padding-bottom:var(--sab)"; document.body.appendChild(probe);
function fitShell() {
  const c = getComputedStyle(probe), h = shellHeight({ standalone: navigator.standalone === true, sw: screen.width, sh: screen.height, iw: innerWidth, ih: innerHeight, sat: parseFloat(c.height) || 0, sab: parseFloat(c.paddingBottom) || 0 });
  if (h) document.documentElement.style.setProperty("--app-h", h + "px"); else document.documentElement.style.removeProperty("--app-h");
}
["resize", "orientationchange", "pageshow"].forEach(e => addEventListener(e, fitShell));

function applyTheme() {
  const t = UI.theme || "auto", dark = t === "dark" || (t === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}
const TABS = { home: ["Home", () => Home], history: ["History", () => History], insights: ["Insights", () => Insights] };
let tab = "home", over = []; // over: screens pushed on top of the current tab
const el = {}; // tab → its element
function makeView(cls = "") { const v = mk("section", "view " + cls); v.innerHTML = '<div class="scroll"></div>'; views.appendChild(v); return v }
function paint(v, scr) { const s = v.firstElementChild, y = s.scrollTop; s.innerHTML = scr.html(); scr.init && scr.init(x => s.querySelector(x), s); s.scrollTop = y }
function render() {
  if (!S.open) { document.body.classList.add("welcome"); if (!el.welcome) { el.welcome = makeView("on"); paint(el.welcome, Welcome) } return }
  if (el.welcome) { el.welcome.remove(); delete el.welcome; document.body.classList.remove("welcome") }
  Object.keys(TABS).forEach(k => { if (!el[k]) el[k] = makeView(k); el[k].classList.toggle("on", k === tab); el[k].inert = k !== tab || over.length > 0 });
  paint(el[tab], TABS[tab][1]()); over.forEach((o, i) => { paint(o.v, o.scr); o.v.inert = i < over.length - 1 });
  tabbar.querySelectorAll("[data-t]").forEach(b => { const on = b.dataset.t === tab; b.classList.toggle("on", on); on ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current") });
  paintSync();
}
function go(t) { while (over.length) over.pop().v.remove(); if (t === tab) el[t].firstElementChild.scrollTo({ top: 0, behavior: "smooth" }); tab = t; render() }
function push(scr) {
  const v = makeView("over enter"); over.push({ v, scr }); render(); v.offsetWidth; v.classList.remove("enter");
  let x0 = null, dx = 0; // swipe from the left edge goes back
  v.addEventListener("touchstart", e => { x0 = e.touches[0].clientX < 28 ? e.touches[0].clientX : null; dx = 0 }, { passive: true });
  v.addEventListener("touchmove", e => { if (x0 == null) return; dx = Math.max(0, e.touches[0].clientX - x0); v.style.transition = "none"; v.style.transform = `translateX(${dx}px)` }, { passive: true });
  v.addEventListener("touchend", () => { if (x0 == null) return; v.style.transition = v.style.transform = ""; if (dx > 90) pop(); x0 = null });
}
function pop() { const o = over.pop(); if (!o) return; o.v.classList.add("enter"); setTimeout(() => o.v.remove(), 280); render() }
const topbar = (title, back) => `<header class="bar">${back ? `<button class="ib" data-back aria-label="Back">${I.back}</button>` : ""}<h1>${esc(title)}</h1></header>`;

let focusBack = null;
function show(box, html, init) {
  focusBack = focusBack || document.activeElement; box.innerHTML = html; box.inert = false; root.inert = true; box.classList.add("on"); scrim.classList.add("on"); box.scrollTop = 0;
  const h = box.querySelector("h2"); if (h) { h.id = box === page ? "pt" : "st"; box.setAttribute("aria-labelledby", h.id); h.tabIndex = -1; h.focus({ preventScroll: true }) }
  init && init(x => box.querySelector(x), box);
}
function hide(box) {
  if (!box.classList.contains("on")) return; box.classList.remove("on"); box.inert = true; if (document.activeElement && box.contains(document.activeElement)) document.activeElement.blur();
  if (!page.classList.contains("on") && !sheet.classList.contains("on")) { scrim.classList.remove("on"); root.inert = false; if (focusBack && focusBack.isConnected) focusBack.focus({ preventScroll: true }); focusBack = null }
}
const openSheet = (h, f) => show(sheet, '<div class="grab"></div>' + h, f), closeSheet = () => hide(sheet), openPage = (h, f) => show(page, h, f), closePage = () => { hide(page); onKey = null };
const modal = () => page.classList.contains("on") || sheet.classList.contains("on");
scrim.onclick = () => sheet.classList.contains("on") ? closeSheet() : closePage();
let onKey = null;
addEventListener("keydown", e => {
  if (e.key === "Escape") return sheet.classList.contains("on") ? closeSheet() : page.classList.contains("on") ? closePage() : pop();
  if (onKey && !/INPUT|TEXTAREA/.test(document.activeElement.tagName) && !e.metaKey && !e.ctrlKey) onKey(e);
});
let toastT;
function toast(msg, action) {
  toastEl.innerHTML = `<span>${esc(msg)}</span>${action ? `<button>${esc(action[0])}</button>` : ""}`; toastEl.classList.toggle("has", !!action);
  if (action) toastEl.querySelector("button").onclick = () => { toastEl.classList.remove("on"); action[1]() };
  toastEl.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove("on"), action ? 5000 : 2600);
}
const dayName = k => { const t = today(), y = dkey(new Date(toDate(t) - 864e5)); if (k === t) return "Today"; if (k === y) return "Yesterday"; const d = toDate(k); return `${d.getDate()} ${monName(k).slice(0, 3)}${k.slice(0, 4) === t.slice(0, 4) ? "" : " " + k.slice(0, 4)}` };
const dayIn = k => dayName(k).replace(/^(Today|Yesterday)$/, x => x.toLowerCase()); // inside a sentence
const agoLong = k => dayIn(k).replace(/^(\d)/, "on $1");
const mark = c => c < 0 ? I.down : c > 0 ? I.up : "", tone = c => c < 0 ? "bad" : c > 0 ? "good" : "";
const money = n => `<span class="num">${rs(n)}</span>`;
const heroNum = n => { const s = num(n); return `<span class="cur">${n < 0 ? "−" : ""}Rs</span>${s}` };

// ---------------------------------------------------------------- Home
/* This month against its starting line: the dashes are where the month began, the solid line is cash at the end of each day. */
function monthLine(x) {
  const t = today(), pts = [x.opening, ...daily(S, x, t)], D = daysIn(x.m), lo = Math.min(...pts), hi = Math.max(...pts), pad = Math.max((hi - lo) * .16, Math.abs(x.opening) * .01, 1);
  const top = hi + pad, span = top - (lo - pad), Y = v => (top - v) / span * 100, X = i => i / D * 100, base = Y(x.opening);
  const line = pts.map((v, i) => `${i ? "L" : "M"}${X(i).toFixed(2)} ${Y(v).toFixed(2)}`).join(""), end = pts.length - 1, area = `${line}L${X(end).toFixed(2)} ${base.toFixed(2)}L0 ${base.toFixed(2)}Z`;
  return `<div class="mline" id="mline" data-pts="${pts.join()}" role="img" aria-label="Cash through ${monName(x.m)}: started at ${rs(x.opening)}, now ${rs(x.closing)}">
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><clipPath id="ca"><rect width="100" height="${base}"/></clipPath><clipPath id="cb"><rect y="${base}" width="100" height="${100 - base}"/></clipPath>
      <path d="${area}" class="fa" clip-path="url(#ca)"/><path d="${area}" class="fb" clip-path="url(#cb)"/><path d="M0 ${base}H100" class="st"/><path d="${line}" class="ln"/></svg>
    <i class="dot" style="left:${X(end)}%;top:${Y(pts[end])}%"></i></div>`;
}
function yearBars(R) { // change per month, up or down from one baseline. History has the same numbers as a list
  const y = today().slice(0, 4), ms = Array.from({ length: 12 }, (_, i) => R.find(x => x.m === `${y}-${p2(i + 1)}`)), up = Math.max(0, ...ms.map(x => x ? x.change : 0)), dn = Math.max(0, ...ms.map(x => x ? -x.change : 0)), k = 72 / (up + dn || 1), U = up ? Math.max(10, up * k) : 8, D = dn ? Math.max(10, dn * k) : 0;
  return `<div class="ybars" style="--up:${U.toFixed(0)}px;--dn:${D.toFixed(0)}px" aria-hidden="true">${ms.map((x, i) => {
    const h = x && x.n && x.change ? Math.max(5, Math.abs(x.change) * k) : 0;
    return `<div class="${x && x.state === "now" ? "now" : ""}"><span>${h ? `<i class="${tone(x.change)}${x.change < 0 ? " dn" : ""}" style="height:${h.toFixed(1)}px"></i>` : `<i class="${x && x.n ? "level" : "none"}"></i>`}</span><b>${MON[i][0]}</b></div>`;
  }).join("")}</div>`;
}
const Home = {
  html() {
    const t = today(), R = rollup(S, t), x = thisMonth(R, t), name = monName(x.m), st = streak(R), owe = owedTotal(S), len = rs(x.closing).length;
    const prev = R[R.indexOf(x) - 1], news = prev && prev.n && UI.seen !== prev.m && prev;
    const kick = st.run ? `${st.run} green month${st.run === 1 ? "" : "s"} in a row` : st.best ? `${name} can start a new streak` : "Your first green month";
    const sub = st.run ? `Finish ${name} at ${rs(x.opening)} or more to make it ${st.run + 1}.${st.best > st.run ? ` Your best is ${st.best}.` : ""}` : `Finish ${name} at ${rs(x.opening)} or more to ${st.best ? `begin again. Your best is ${st.best}` : "start your streak"}.`;
    return `<div class="surface"><div class="shead"><span id="hlabel">Cash now</span><button class="ib" id="gear" aria-label="Settings">${I.gear}</button></div>
        <div class="hero num" id="hero" style="--n:${Math.max(9, len)}">${heroNum(x.closing)}</div>${monthLine(x)}<p class="startl">${name} started at ${money(x.opening)}</p></div>
      <div class="pad">
        ${news ? `<div class="news"><div><b>${monName(news.m)} finished ${news.change >= 0 ? "green" : "lower"}</b><p>${news.change >= 0 ? `You ended it ${news.change ? rs(news.change) + " higher" : "level with where it began"}. Same again in ${name}.` : `It ended ${rs(-news.change)} down. ${name} is a fresh start from ${rs(x.opening)}.`}</p></div><button class="ib" id="seen" aria-label="Dismiss">${I.x}</button></div>` : ""}
        <section class="now"><h2>${name} so far</h2><div class="chg num ${tone(x.change)}" id="chg">${mark(x.change)}${plus(x.change)}</div><p id="coach">${esc(coach(S, t))}</p></section>
        <button class="card tapc" id="year"><b class="ttl" id="streak">${kick}</b><p>${sub}</p>${yearBars(R)}<span class="sr">See each month in History</span></button>
        <button class="lrow" id="owed"><span class="main"><b>${owe ? "Owed to you" : S.owed.length ? "All collected" : "Owed to you"}</b><small>${owe ? `Cash plus owed: ${rs(x.closing + owe)}` : S.owed.length ? "Nobody owes you anything right now" : "Track money people need to pay you"}</small></span><span class="amt num" id="owedamt">${owe ? rs(owe) : ""}</span>${I.chev}</button>
      </div>`;
  },
  init(q) {
    q("#gear").onclick = () => push(Settings); q("#year").onclick = () => go("history"); q("#owed").onclick = () => push(Owed);
    if (q("#seen")) q("#seen").onclick = () => { UI.seen = R1(); saveUI(); render() };
    const c = q("#mline"), dot = c.querySelector(".dot"), pts = c.dataset.pts.split(",").map(Number), m = monthOf(today()), rest = [q("#hero").innerHTML, dot.style.left, dot.style.top];
    const svgY = [...c.querySelector(".ln").getAttribute("d").matchAll(/[ML][\d.]+ ([\d.]+)/g)].map(a => a[1]); // drag along the line to read any day
    const at = e => { const r = c.getBoundingClientRect(), i = Math.max(1, Math.min(pts.length - 1, Math.round((e.clientX - r.left) / r.width * daysIn(m)))); q("#hlabel").textContent = i === pts.length - 1 ? "Cash now" : `End of ${i} ${monName(m)}`; q("#hero").innerHTML = heroNum(pts[i]); dot.style.left = i / daysIn(m) * 100 + "%"; dot.style.top = svgY[i] + "%" };
    const off = () => { q("#hlabel").textContent = "Cash now"; q("#hero").innerHTML = rest[0]; dot.style.left = rest[1]; dot.style.top = rest[2] };
    c.onpointerdown = at; c.onpointermove = e => { if (e.pointerType === "mouse" || e.buttons) at(e) }; c.onpointerup = c.onpointercancel = c.onpointerleave = off;
  }
};
const R1 = () => { const R = rollup(S, today()), i = R.findIndex(x => x.state === "now"); return i > 0 ? R[i - 1].m : "" };

// ---------------------------------------------------------------- History
const txTitle = t => { const o = t.rid && S.owed.find(o => o.id === t.rid); return t.note || (o && (o.who || o.what)) || t.cat };
const History = {
  html() {
    const R = rollup(S, today()).filter(x => x.state !== "ahead" || x.n).reverse();
    return `${topbar("History")}<div class="pad">${S.tx.length ? "" : `<div class="empty"><b>Nothing logged yet</b><p>Every expense and income shows up here, month by month.</p><button class="btn" data-add>Add your first one</button></div>`}
      ${R.map(x => {
      if (!x.n && !S.tx.length) return "";
      const list = S.tx.filter(t => monthOf(t.d) === x.m).sort((a, b) => a.d < b.d ? 1 : a.d > b.d ? -1 : (b.t || 0) - (a.t || 0)); let day = "";
      return `<section class="month" data-m="${x.m}"><div class="mh"><h2>${monName(x.m)}${x.m.slice(0, 4) === today().slice(0, 4) ? "" : " " + x.m.slice(0, 4)}</h2><span class="badge num ${tone(x.change)}">${mark(x.change)}${x.n ? plus(x.change) : "Nothing logged"}</span></div>
        <p class="oc num">${rs(x.opening)} <i>to</i> ${rs(x.closing)}</p>
        ${list.length ? `<div class="list">${list.map(t => { const d = toDate(t.d), first = t.d !== day; day = t.d; return `<button class="trow${first ? " first" : ""}" data-id="${esc(t.id)}"><span class="day" aria-label="${first ? dayName(t.d) : ""}">${first ? `<b class="num">${d.getDate()}</b><small>${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getDay()]}</small>` : ""}</span><span class="main"><b>${esc(txTitle(t))}</b>${txTitle(t) !== t.cat ? `<small>${esc(t.cat)}</small>` : ""}</span><span class="amt num">${plus(signed(t))}</span></button>` }).join("")}</div>` : ""}</section>`;
    }).join("")}</div>`;
  },
  init(q, s) { s.querySelectorAll("[data-id]").forEach(b => b.onclick = () => entry(S.tx.find(t => t.id === b.dataset.id))); if (q("[data-add]")) q("[data-add]").onclick = () => entry() }
};

// ---------------------------------------------------------------- Insights
let insM = null;
const Insights = {
  html() {
    const t = today(), R = rollup(S, t).filter(x => x.state !== "ahead"), i = Math.max(0, R.findIndex(x => x.m === (insM || monthOf(t)))), x = R[i], name = monName(x.m), out = byCat(S, x.m, "Expense"), inn = byCat(S, x.m, "Income"), owe = owedTotal(S);
    const bars = (a, all) => `<div class="cbars">${a.map(c => `<div class="cb"><span class="k">${esc(c.cat)}</span><span class="v num">${rs(c.amt)}<small>${Math.round(c.amt / all * 100) || "<1"}%</small></span><i><b style="width:${(c.amt / a[0].amt * 100).toFixed(1)}%"></b></i></div>`).join("")}</div>`;
    const T = R.slice(-6), has = T.filter(y => y.exp).length > 1, max = Math.max(...T.map(y => y.exp), 1), past = R.filter(y => y.m < x.m && y.exp).slice(-3), avg = past.length ? total(past, y => y.exp) / past.length : 0;
    return `${topbar("Insights")}<div class="pad"><div class="mnav"><button class="ib" id="mp" aria-label="Earlier month" ${i ? "" : "disabled"}>${I.back}</button><b>${name}${x.m.slice(0, 4) === t.slice(0, 4) ? "" : " " + x.m.slice(0, 4)}</b><button class="ib" id="mn" aria-label="Later month" ${i < R.length - 1 ? "" : "disabled"}>${I.next}</button></div>
      ${x.n ? `<div class="stats"><div class="big"><small>Spent</small><b class="num" id="spent">${rs(x.exp)}</b></div><div><small>Came in</small><b class="num">${rs(x.inc)}</b></div><div><small>${x.change < 0 ? "Short by" : "Kept"}</small><b class="num">${rs(Math.abs(x.change))}</b></div></div>
        ${avg && x.state !== "now" ? `<p class="sub">${x.exp <= avg ? `${rs(avg - x.exp)} less` : `${rs(x.exp - avg)} more`} spending than the ${past.length === 1 ? "month" : past.length + " months"} before.</p>` : ""}
        ${out.length ? `<h2 class="sec">Where it went</h2>${bars(out, x.exp)}` : `<p class="sub">No spending logged in ${name}.</p>`}${inn.length ? `<h2 class="sec">Where it came from</h2>${bars(inn, x.inc)}` : ""}`
        : `<div class="empty"><b>No numbers for ${name} yet</b><p>Log an expense and you'll see where your money goes.</p><button class="btn" data-add>Add an expense</button></div>`}
      ${has ? `<h2 class="sec">Spending by month</h2><div class="tbars" role="img" aria-label="${T.map(y => `${monName(y.m)} ${rs(y.exp)}`).join(", ")}">${T.map(y => `<div class="${y.m === x.m ? "on" : ""}"><small class="num">${y.exp ? short(y.exp).slice(1) : "0"}</small><i style="height:${Math.max(2, y.exp / max * 96).toFixed(0)}px"></i><b>${monName(y.m).slice(0, 3)}</b></div>`).join("")}</div>` : ""}
      <h2 class="sec">Owed to you</h2><button class="lrow" id="owed"><span class="main"><b>${owe ? "Still to come in" : S.owed.length ? "All collected" : "Nothing tracked yet"}</b><small>${owe ? `From ${S.owed.filter(o => leftOn(S, o)).length === 1 ? "1 entry" : S.owed.filter(o => leftOn(S, o)).length + " entries"}` : "Add money someone needs to pay you"}</small></span><span class="amt num">${owe ? rs(owe) : ""}</span>${I.chev}</button></div>`;
  },
  init(q) {
    const R = rollup(S, today()).filter(x => x.state !== "ahead"), i = R.findIndex(x => x.m === (insM || monthOf(today()))), mv = d => () => { insM = R[i + d].m; if (insM === monthOf(today())) insM = null; render() };
    q("#mp").onclick = mv(-1); q("#mn").onclick = mv(1); q("#owed").onclick = () => push(Owed); if (q("[data-add]")) q("[data-add]").onclick = () => entry();
  }
};

// ---------------------------------------------------------------- Add and edit one transaction
/* Digits, a category, Save. Things logged more than once before are offered as they were, which makes them two taps. */
function again() {
  const from = dkey(new Date(Date.now() - 75 * 864e5)), g = {};
  S.tx.forEach(t => { if (t.d < from || t.rid) return; const k = [t.type, t.cat, t.amt, t.note].join("|"); (g[k] = g[k] || { t, n: 0 }).n++; if (t.d > g[k].t.d) g[k].t = t });
  return Object.values(g).filter(x => x.n > 1).sort((a, b) => b.n - a.n || (a.t.d < b.t.d ? 1 : -1)).slice(0, 3).map(x => x.t);
}
function entry(old, preset) {
  const e = Object.assign({ type: "Expense", cat: "", amt: 0, d: today(), note: "" }, old, preset), t0 = today(), rep = old || preset ? [] : again();
  let str = e.amt ? String(e.amt) : "";
  const used = {}; S.tx.forEach(t => used[t.type + t.cat] = (used[t.type + t.cat] || 0) + 1);
  const cats = () => { const a = (e.type === "Income" ? CATS_IN : CATS_OUT).slice(); if (e.cat && !a.includes(e.cat)) a.unshift(e.cat); return a.map((c, i) => [c, i]).sort((x, y) => (used[e.type + y[0]] || 0) - (used[e.type + x[0]] || 0) || x[1] - y[1]).map(x => x[0]) };
  const open = () => S.owed.filter(o => leftOn(S, o) > 0 || o.id === e.rid);
  openPage(`<header class="phead"><button class="ib" id="px" aria-label="Close">${I.x}</button><h2>${old ? "Edit" : "Add"}</h2>${old ? '<button class="dlink" id="edel">Delete</button>' : '<span class="ib"></span>'}</header>
    <div class="seg" role="radiogroup" aria-label="Type"><button role="radio" data-ty="Expense">Expense</button><button role="radio" data-ty="Income">Income</button></div>
    <div class="amount num" id="amount" aria-live="polite"></div><div class="slot" id="slot"></div>
    <div class="two"><label class="pill"><span class="sr">Date</span>${I.cal}<span id="dlab"></span><input type="date" id="edate" max="${t0}" value="${e.d}"></label><input class="pill grow" id="enote" type="text" maxlength="80" placeholder="Who or what for" aria-label="Note, optional" autocomplete="off" enterkeyhint="done" value="${esc(e.note)}"></div>
    <div class="cats" id="cats" role="radiogroup" aria-label="Category"></div>
    <div class="keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9, "000", 0, "del"].map(k => `<button data-k="${k}" ${k === "del" ? 'aria-label="Delete digit"' : ""}>${k === "del" ? I.del : k}</button>`).join("")}</div>
    <button class="btn" id="esave"></button>`, (q, box) => {
    const amt = () => +str || 0;
    const slot = () => {
      const s = q("#slot"), m = monthOf(e.d), x = rollup(S, t0).find(y => y.m === m), chip = (i, l, on) => `<button class="chip${on ? " on" : ""}" data-i="${i}"${on == null ? "" : ` aria-pressed="${!!on}"`}>${l}</button>`;
      if (e.type === "Income" && e.cat === RECEIVED && open().length) { // which owed amount is this?
        s.innerHTML = `<span>From</span>` + open().map((o, i) => chip(i, esc(o.who || o.what || "Unnamed"), e.rid === o.id)).join("") + chip(-1, "Not listed", !e.rid);
        s.querySelectorAll("button").forEach(b => b.onclick = () => { const o = open()[+b.dataset.i]; e.rid = o ? o.id : undefined; if (o && !amt()) str = String(leftOn(S, o)); draw() });
      } else if (!amt() && rep.length) {
        s.innerHTML = `<span>Again</span>` + rep.map((t, i) => chip(i, `${esc(t.note || t.cat)} ${num(t.amt)}`)).join("");
        s.querySelectorAll("button").forEach(b => b.onclick = () => { const t = rep[+b.dataset.i]; Object.assign(e, { type: t.type, cat: t.cat, note: t.note }); q("#enote").value = t.note; str = String(t.amt); draw(true) });
      } else if (S.open && m < S.open.month) s.innerHTML = `<span>Before your starting balance, so cash now stays the same.</span>`;
      else { const was = (x ? x.change : 0) - (old && monthOf(old.d) === m ? signed(old) : 0), then = was + (e.type === "Income" ? 1 : -1) * amt(); s.innerHTML = amt() ? `<span class="num">${monName(m)} becomes <b class="${tone(then)}">${plus(then)}</b></span>` : "" }
    };
    const draw = sort => {
      box.querySelectorAll("[data-ty]").forEach(b => { const on = b.dataset.ty === e.type; b.classList.toggle("on", on); b.setAttribute("aria-checked", on) });
      q("#amount").innerHTML = `<span class="cur">Rs</span><span class="${amt() ? "" : "ph"}">${num(amt())}</span>`; q("#amount").style.setProperty("--n", Math.max(8, num(amt()).length + 3));
      q("#dlab").textContent = dayName(e.d);
      if (sort) q("#cats").innerHTML = cats().map(c => `<button class="chip" role="radio" data-c="${esc(c)}">${esc(c)}</button>`).join("");
      box.querySelectorAll("[data-c]").forEach(b => { const on = b.dataset.c === e.cat; b.classList.toggle("on", on); b.setAttribute("aria-checked", on); b.onclick = () => { e.cat = b.dataset.c; if (e.cat !== RECEIVED) delete e.rid; else if (!e.rid && open().length === 1) { e.rid = open()[0].id; if (!amt()) str = String(leftOn(S, open()[0])) } draw() } });
      const b = q("#esave"), ready = amt() && e.cat; b.classList.toggle("off", !ready); b.setAttribute("aria-disabled", !ready);
      b.textContent = !amt() ? "Enter an amount" : !e.cat ? "Pick a category" : old ? "Save changes" : `Save ${rs(amt())} ${e.type === "Income" ? "income" : "expense"}`; slot();
    };
    const key = k => { if (k === "del") str = str.replace(/\..*$/, "").slice(0, -1); else if ((str + k).length <= 9) str = (str + k).replace(/^0+/, ""); draw() };
    box.querySelectorAll("[data-k]").forEach(b => b.onclick = () => key(b.dataset.k));
    onKey = ev => { if (/^\d$/.test(ev.key)) key(ev.key); else if (ev.key === "Backspace") key("del"); else return; ev.preventDefault() };
    box.querySelectorAll("[data-ty]").forEach(b => b.onclick = () => { if (e.type === b.dataset.ty) return; e.type = b.dataset.ty; if (!(e.type === "Income" ? CATS_IN : CATS_OUT).includes(e.cat)) e.cat = ""; delete e.rid; draw(true); q("#cats").scrollLeft = 0 });
    const de = q("#edate"); de.onclick = () => { try { de.showPicker() } catch (x) { } }; de.onchange = () => { e.d = isDay(de.value) ? (de.value > t0 ? t0 : de.value) : t0; de.value = e.d; draw() };
    q("#enote").oninput = () => e.note = q("#enote").value; q("#enote").onkeydown = ev => { if (ev.key === "Enter") q("#enote").blur() };
    q("#px").onclick = closePage;
    if (old) q("#edel").onclick = () => { const i = S.tx.findIndex(t => t.id === old.id); if (i < 0) return closePage(); const [gone] = S.tx.splice(i, 1); closePage(); save(); toast(`Deleted ${rs(gone.amt)}`, ["Undo", () => { S.tx.push(gone); save() }]) };
    q("#esave").onclick = () => {
      if (!amt() || !e.cat) { const n = q(!amt() ? "#amount" : "#cats"); n.classList.remove("nudge"); n.offsetWidth; n.classList.add("nudge"); return }
      const rec = Object.assign({}, old, { id: old ? old.id : uid(), d: e.d, type: e.type, cat: e.cat, amt: amt(), note: e.note.trim(), t: old ? old.t : Date.now() }); if (e.rid) rec.rid = e.rid; else delete rec.rid;
      const i = old ? S.tx.findIndex(t => t.id === old.id) : -1; if (i >= 0) S.tx[i] = rec; else S.tx.push(rec);
      closePage(); save(); const m = monthOf(rec.d), x = rollup(S, t0).find(y => y.m === m);
      toast(old ? "Changes saved" : S.open && m < S.open.month ? "Saved. Cash now stays the same" : `Saved. ${monName(m)} is at ${plus(x.change)}`);
    };
    draw(true);
  });
}

// ---------------------------------------------------------------- Owed to you
const oname = o => o.who || o.what || "Unnamed";
const Owed = {
  html() {
    const t = today(), open = S.owed.filter(o => leftOn(S, o) > 0).sort((a, b) => (a.exp || "9") < (b.exp || "9") ? -1 : 1), done = S.owed.filter(o => !leftOn(S, o));
    const row = o => { const got = received(S, o), left = leftOn(S, o), bits = [o.who && o.what, !left ? "All received" : got && `${rs(got)} received`, left && o.exp && (o.exp < t ? `Was due ${dayIn(o.exp)}` : `Expected ${dayIn(o.exp)}`)].filter(Boolean); return `<button class="lrow" data-o="${esc(o.id)}"><span class="main"><b>${esc(oname(o))}</b>${bits.length ? `<small>${esc(bits.join(" · "))}</small>` : ""}</span><span class="amt num">${rs(left || o.amt)}</span></button>` };
    return `${topbar("Owed to you", 1)}<div class="pad">${S.owed.length ? `<div class="stats"><div class="big"><small>Still to come in</small><b class="num" id="ototal">${rs(owedTotal(S))}</b></div></div><p class="sub">It joins your cash when it's received, not before.</p>
      ${open.length ? `<div class="list in">${open.map(row).join("")}</div>` : ""}${done.length ? `<h2 class="sec">Received</h2><div class="list in">${done.map(row).join("")}</div>` : ""}<button class="btn ghost" id="oadd">Add money owed to you</button>`
      : `<div class="empty"><b>Nobody on the list</b><p>Money people need to pay you shows up here until it lands in your account.</p><button class="btn" id="oadd">Add money owed to you</button></div>`}</div>`;
  },
  init(q, s) {
    q("#oadd").onclick = () => owedForm(); s.querySelectorAll("[data-o]").forEach(b => b.onclick = () => {
      const o = S.owed.find(o => o.id === b.dataset.o), left = leftOn(S, o);
      openSheet(`<h2>${esc(oname(o))}</h2><p class="sub">${left ? `${rs(left)} still to come in.` : `${rs(o.amt)}, all received.`}</p>${left ? '<button class="btn" id="orec">Record money received</button>' : ""}<button class="btn ghost" id="oedit">Edit details</button><button class="btn red" id="odel">Remove from list</button>`, q => {
        if (left) q("#orec").onclick = () => { closeSheet(); entry(null, { type: "Income", cat: RECEIVED, amt: left, rid: o.id }) };
        q("#oedit").onclick = () => { closeSheet(); owedForm(o) };
        q("#odel").onclick = () => { S.owed = S.owed.filter(x => x.id !== o.id); closeSheet(); save(); toast("Removed. Your cash is unchanged", ["Undo", () => { S.owed.push(o); save() }]) };
      });
    });
  }
};
const field = (id, label, attrs, hint = "") => `<label class="field"><span>${label}</span><input id="${id}" autocomplete="off" ${attrs}>${hint ? `<small>${hint}</small>` : ""}<em id="${id}-e" role="alert"></em></label>`;
const moneyIn = (i, neg) => { i.addEventListener("input", () => { const m = neg && /^\s*[-−]/.test(i.value) ? "-" : "", v = i.value.replace(/\D/g, "").slice(0, 9); i.value = v ? m + (+v).toLocaleString("en-US") : m }); return () => i.value.replace(/\D/g, "") === "" ? null : +i.value.replace(/,/g, "") };
const need = (q, id, msg) => { const i = q("#" + id), e = q(`#${id}-e`); e.textContent = msg; i.setAttribute("aria-invalid", "true"); i.focus(); i.addEventListener("input", () => { e.textContent = ""; i.removeAttribute("aria-invalid") }, { once: true }) };
function owedForm(o) {
  openPage(`<header class="phead"><button class="ib" id="px" aria-label="Close">${I.x}</button><h2>${o ? "Edit money owed" : "Money owed to you"}</h2><span class="ib"></span></header>
    ${field("oamt", "Amount in rupees", `inputmode="numeric" placeholder="0" value="${o ? num(o.amt) : ""}"`)}${field("owho", "Who owes you", `maxlength="60" placeholder="Name" value="${o ? esc(o.who) : ""}"`)}${field("owhat", "What for (optional)", `maxlength="80" value="${o ? esc(o.what) : ""}"`)}${field("oexp", "Expected by (optional)", `type="date" value="${o ? esc(o.exp || "") : ""}"`)}
    <button class="btn" id="osave">${o ? "Save changes" : "Add to list"}</button>`, q => {
    const v = moneyIn(q("#oamt")); q("#px").onclick = closePage;
    q("#osave").onclick = () => {
      if (!v()) return need(q, "oamt", "Enter how much you're owed"); const who = q("#owho").value.trim(), what = q("#owhat").value.trim(); if (!who && !what) return need(q, "owho", "Add a name so you know who to ask");
      const r = Object.assign({ id: uid(), t: Date.now() }, o, { who, what, amt: v(), exp: isDay(q("#oexp").value) ? q("#oexp").value : "" }), i = S.owed.findIndex(x => x.id === r.id);
      if (i >= 0) S.owed[i] = r; else S.owed.push(r); closePage(); save(); toast(o ? "Changes saved" : "Added to your list");
    };
  });
}

// ---------------------------------------------------------------- Settings
const Settings = {
  html() {
    const th = UI.theme || "auto", row = (id, a, v = "", extra = "") => `<button class="lrow" id="${id}"><span class="main"><b>${a}</b></span><span class="val num" ${extra}>${v}</span>${I.chev}</button>`;
    return `${topbar("Settings", 1)}<div class="pad"><h2 class="sec">Look</h2><div class="seg" role="radiogroup" aria-label="Look">${[["auto", "Automatic"], ["light", "Light"], ["dark", "Dark"]].map(([k, l]) => `<button role="radio" data-th="${k}" class="${k === th ? "on" : ""}" aria-checked="${k === th}">${l}</button>`).join("")}</div>
      <h2 class="sec">Balance</h2><div class="list in">${row("sfix", "Match my real balance", rs(thisMonth(rollup(S, today()), today()).closing))}${row("sopen", "Starting balance", rs(S.open.amt))}</div>
      <h2 class="sec">Coach sync</h2><div class="list in">${row("ssync", "Sync with my Mac mini", "", "data-synclabel")}</div>
      <h2 class="sec">Backup</h2><div class="list in"><button class="lrow" id="exp"><span class="main"><b>Export a backup file</b></span></button><button class="lrow" id="imp"><span class="main"><b>Import a backup file</b></span></button></div><input type="file" id="file" accept="application/json,.json" hidden>
      <p class="foot">Your data lives on this phone. Money Log ${APP_V}</p></div>`;
  },
  init(q, s) {
    s.querySelectorAll("[data-th]").forEach(b => b.onclick = () => { UI.theme = b.dataset.th; saveUI(); applyTheme(); render() });
    q("#sfix").onclick = () => amountForm("Match my real balance", "What you really have now", "If something wasn't logged, this adds one correction so the app agrees with your bank and wallet.", null, "Update balance", v => {
      const gap = v - thisMonth(rollup(S, today()), today()).closing; if (!gap) return "It already matches";
      const c = { id: uid(), d: today(), type: gap > 0 ? "Income" : "Expense", cat: "Other", amt: Math.abs(gap), note: "Balance correction", t: Date.now() }; S.tx.push(c); save(); return `Corrected by ${plus(gap)}`;
    });
    q("#sopen").onclick = () => amountForm("Starting balance", `Cash at the start of ${monName(S.open.month)} ${S.open.month.slice(0, 4)}`, "Every month builds on this number. Change it only if it was wrong.", S.open.amt, "Save starting balance", v => { S.open = { ...S.open, amt: v }; save(); return "Starting balance saved" });
    q("#ssync").onclick = () => push(Sync); q("#exp").onclick = exportBackup; const f = q("#file"); q("#imp").onclick = () => f.click(); f.onchange = () => { if (f.files[0]) importBackup(f.files[0]); f.value = "" };
  }
};
function amountForm(title, label, hint, val, cta, done) {
  openPage(`<header class="phead"><button class="ib" id="px" aria-label="Close">${I.x}</button><h2>${title}</h2><span class="ib"></span></header>${field("aamt", label, `inputmode="numeric" placeholder="0" value="${val == null ? "" : (val < 0 ? "-" : "") + num(val)}"`, hint)}<button class="btn" id="asave">${cta}</button>`, q => {
    const v = moneyIn(q("#aamt"), true); q("#px").onclick = closePage; q("#asave").onclick = () => { if (v() == null) return need(q, "aamt", "Enter an amount, 0 is fine"); const m = done(v()); closePage(); toast(m) };
  });
}
const codeField = id => field(id, "Setup code", `type="text" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="${UI.sync && UI.sync.secret ? "Saved. Paste a new one to replace it" : "Starts with ML1."}"`);
function wireCode(q, id, used) {
  const i = q("#" + id), e = q(`#${id}-e`);
  i.oninput = () => { const j = readSetup(i.value); if (!j) { if (!i.value.trim()) { e.textContent = ""; i.removeAttribute("aria-invalid") } return } i.value = ""; e.textContent = ""; i.blur(); used(useSetup(j)) };
  i.onblur = () => { if (i.value.trim() && !readSetup(i.value)) { e.textContent = "That code is incomplete. Copy the whole line, starting with ML1."; i.setAttribute("aria-invalid", "true") } };
}
const sendNow = async () => { if (!syncReady()) return; const r = await syncNow(); if (r.ok) toast("In sync with your Mac mini") };
const Sync = {
  html: () => `${topbar("Coach sync", 1)}<div class="pad"><p class="sub">Keeps your log the same here and on your own Mac mini. Changes go both ways: what you log here goes there, and what Azmuth logs there shows up here. It travels encrypted through a Cloudflare link and is stored only on the mini.</p>
    <button class="lrow" id="synctg" role="switch" aria-checked="${!!syncCfg().on}"><span class="main"><b>Sync with my Mac mini</b></span><i class="sw"></i></button><div data-syncstat role="status"></div>
    ${codeField("sycode")}<button class="btn" id="syncgo">Sync now</button><p class="foot">It syncs when you open the app, and sends as you leave it. iPhones don't let a web app sync while it's closed.</p></div>`,
  init(q) {
    q("#synctg").onclick = () => { const c = syncCfg(); c.on = !c.on; delete c.err; saveUI(); render(); sendNow() };
    wireCode(q, "sycode", () => { render(); sendNow() }); q("#syncgo").onclick = sendNow;
  }
};

// ---------------------------------------------------------------- first run
const Welcome = {
  html() {
    const ios = /iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone;
    return `<div class="hello"><div><img src="icons/icon-192.png" alt="" width="64" height="64"><h1>End every month with more than you started.</h1><p>Money Log draws a line where each month begins. Your job is to finish above it.</p></div>
      ${ios ? '<p class="tip"><b>Install it first.</b> Tap Share, then Add to Home Screen, and set up there. Safari and the installed app keep separate data.</p>' : ""}
      <div id="wcash">${field("wamt", "Cash you have right now, in rupees", 'inputmode="numeric" placeholder="0"')}<button class="btn" id="wgo">Set my starting line</button><button class="btn quiet" id="wcode">I have a setup code</button></div>
      <div id="wsetup" hidden>${codeField("wsy")}<p class="tip">Paste the whole line. It fills in your numbers and turns on Coach sync.</p><button class="btn quiet" id="wback">Enter my cash instead</button></div></div>`;
  },
  init(q) {
    const v = moneyIn(q("#wamt")), sw = c => () => { q("#wcash").hidden = c; q("#wsetup").hidden = !c };
    q("#wgo").onclick = () => { if (v() == null) return need(q, "wamt", "Enter an amount, 0 is fine"); S.open = { month: monthOf(today()), amt: v() }; save() };
    q("#wcode").onclick = sw(true); q("#wback").onclick = sw(false);
    wireCode(q, "wsy", seeded => { if (!seeded) { toast("Sync is on. Now enter your cash"); sw(false)() } else toast("You're set up"); syncNow() });
  }
};

// ---------------------------------------------------------------- start
function boot() {
  if (/[?&]sim=1/.test(location.search)) document.documentElement.classList.add("sim"); // simulated iPhone insets, for the tests
  applyTheme(); matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme); fitShell(); [100, 600, 2000].forEach(t => setTimeout(fitShell, t)); // iOS settles the insets a moment after launch
  tabbar.innerHTML = `<div class="in">${Object.entries(TABS).map(([k, [l]]) => `<button data-t="${k}">${I[k]}<span>${l}</span></button>`).join("")}<button class="plus" id="add"><i>${I.add}</i><span>Add</span></button></div>`;
  tabbar.querySelectorAll("[data-t]").forEach(b => b.onclick = () => go(b.dataset.t)); tabbar.querySelector("#add").onclick = () => entry();
  views.addEventListener("click", e => { if (e.target.closest("[data-back]")) pop() });
  render(); initSync(); if (loadNote) setTimeout(() => toast(loadNote), 400);
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
  let day = today(), waiting = false;
  document.addEventListener("visibilitychange", () => { if (document.hidden) { if (waiting && !modal()) location.reload() } else { fitShell(); if (day !== today() && !modal()) { day = today(); render() } } });
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    const had = !!navigator.serviceWorker.controller; navigator.serviceWorker.register("sw.js").catch(() => { });
    // a new version took over: reload quietly, but never while something is being typed
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (!had) return; if (!modal() && !over.length) location.reload(); else waiting = true });
  }
}
boot();
