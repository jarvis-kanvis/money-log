"use strict";
/* Coach sync (off until the setup code is pasted): sends the full log to a receiver the user runs on their own computer. Nothing goes anywhere else.
   The computer's address changes now and then, so it's looked up in sync-endpoint.json (same site, kept current by tools/sync/tunnel.py) before each push.
   Settings live in UI.sync (localStorage "moneylog.ui"), never in S, so the secret is in no export and no push.
   Pushes 2.5 s after the last change, when the app opens, goes to the background or comes back online, and at least daily while it's used.
   A failed push stays pending and is retried on the next of those, and every 2 minutes while the app is open. */

const SYNC_WAIT = 2500, SYNC_DAILY = 20 * 36e5;
const syncCfg = () => UI.sync || (UI.sync = {});
const syncReady = () => { const c = UI.sync; return !!(c && c.on && c.secret) };
// The secret is sent to this address, so only a Cloudflare quick tunnel is accepted (or this computer, for the tests).
const epOk = u => { try { const x = new URL(u); return (x.protocol === "https:" && x.hostname.endsWith(".trycloudflare.com")) || (x.protocol === "http:" && x.hostname === "127.0.0.1" && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) } catch (e) { return false } };
async function syncAddress(signal) { // the last known address covers a failed lookup
  try { const r = await fetch("sync-endpoint.json?t=" + Date.now(), { cache: "no-store", signal }), j = r.ok ? await r.json() : null; if (j && epOk(j.url)) UI.sync.ep = j.url } catch (e) { }
  return epOk(UI.sync.ep) ? UI.sync.ep : null;
}
let syncT = 0, syncBusy = null, syncAgain = false;
function syncSoon() { if (!syncReady()) return; if (!UI.sync.pending) { UI.sync.pending = 1; saveUI() } clearTimeout(syncT); syncT = setTimeout(syncNow, SYNC_WAIT) }
function syncNow(leaving) { // → {ok} or {err}
  if (!syncReady()) return Promise.resolve({ err: "off" });
  if (syncBusy) { syncAgain = true; return syncBusy }
  clearTimeout(syncT); const c = UI.sync, body = JSON.stringify({ app: "moneylog", sent: new Date().toISOString(), day: today(), data: S });
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 20000);
  c.pending = 1;
  const opts = { method: "POST", mode: "cors", credentials: "omit", cache: "no-store", headers: { "content-type": "application/json", "x-coach-secret": c.secret }, body, signal: ac.signal };
  if (leaving === true && body.length < 6e4) opts.keepalive = true;
  // leaving: there's no time for a lookup, so use the address from last time
  syncBusy = (leaving === true && epOk(c.ep) ? Promise.resolve(c.ep) : syncAddress(ac.signal)).then(u => u ? fetch(u, opts) : Promise.reject(Error("no address"))).then(async r => {
    if (r.status === 401 || r.status === 403) return { err: "secret" };
    let j = null; try { j = await r.json() } catch (e) { }
    return r.ok && j && j.ok ? { ok: true, kept: j.result === "kept-latest" } : { err: "server" }; // anything that doesn't confirm it stored the log counts as failed
  }).catch(() => ({ err: navigator.onLine === false ? "offline" : "reach" })).then(res => {
    clearTimeout(t); syncBusy = null;
    if (res.ok) { c.last = Date.now(); delete c.err; if (res.kept) c.kept = 1; else delete c.kept; if (!syncAgain) delete c.pending } else c.err = res.err;
    saveUI(); paintSync(); if (syncAgain) { syncAgain = false; if (res.ok) syncSoon() }
    return res;
  });
  paintSync(); return syncBusy;
}
const syncDue = () => syncReady() && (UI.sync.pending || !UI.sync.last || Date.now() - UI.sync.last > SYNC_DAILY);
function initSync() {
  if (syncDue()) setTimeout(syncNow, 1200);
  addEventListener("online", () => { if (syncDue()) syncNow() });
  document.addEventListener("visibilitychange", () => { if (syncReady() && UI.sync.pending && document.hidden) syncNow(true); else if (!document.hidden && syncDue()) syncNow() });
  setInterval(() => { if (!document.hidden && syncDue() && UI.sync.err !== "secret") syncNow() }, 2 * 6e4);
}
const SYNC_ERR = { offline: "You're offline. It sends when you're back.", reach: "Can't reach your Mac mini right now. It keeps trying while the app is open.", secret: "The Mac mini refused the secret. Paste the setup code again.", server: "Your Mac mini answered but didn't save it. Send again." };
function syncAgo(t) { const m = Math.floor((Date.now() - t) / 6e4); return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.floor(m / 60) + " h ago" : agoLong(dkey(new Date(t))) }
function syncLabel() { const c = UI.sync || {}; return !c.on ? "Off" : !syncReady() ? "Not set up" : c.err ? "Not sent" : c.last ? syncAgo(c.last) : "On" }
function syncStatus() {
  const c = UI.sync || {};
  if (syncBusy) return { t: "Sending…", m: "Your log stays on this phone either way." };
  if (!syncReady()) return { t: c.on ? "Add the setup code to start" : "Off", m: "Your log is saved on this phone only." };
  if (c.err) return { bad: 1, t: SYNC_ERR[c.err] || SYNC_ERR.reach, m: `Nothing is lost: your log is on this phone.${c.last ? ` Last sent ${syncAgo(c.last)}.` : ""}` };
  if (c.kept) return { bad: 1, t: "Your Mac mini kept its fuller log", m: "This phone's log has no transactions, so it didn't replace the one there. Import a backup if yours is missing." };
  return c.last ? { ok: 1, t: `Sent ${syncAgo(c.last)}`, m: c.pending ? "Newer changes go out in a moment." : "Your Mac mini has your latest log." } : { t: "Ready", m: "Nothing sent yet." };
}
function paintSync() {
  document.querySelectorAll("[data-synclabel]").forEach(e => e.textContent = syncLabel());
  document.querySelectorAll("[data-syncstat]").forEach(e => { const s = syncStatus(); e.className = "syncstat" + (s.bad ? " bad" : s.ok ? " ok" : ""); e.innerHTML = `<i>${s.ok ? I.check : s.bad ? "!" : ""}</i><div><b>${esc(s.t)}</b><span>${esc(s.m)}</span></div>` });
  document.querySelectorAll("#syncgo").forEach(b => { b.disabled = !syncReady() || !!syncBusy; b.textContent = syncBusy ? "Sending…" : "Send now" });
}
/* One pasteable code: ML1.<base64url of {"s":secret, "o":{"m":"2027-01","a":cash}, "r":[{who,what,amt,exp}]}>. o and r are the starting figures. They travel
   in the code because this repo is public, and are only used on a phone that has nothing set up yet. */
function readSetup(code) {
  try {
    const m = code.trim().match(/^ML1\.([A-Za-z0-9_-]+)$/); if (!m) return null;
    const j = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(m[1].replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0))));
    return typeof j.s === "string" && j.s ? j : null;
  } catch (e) { return null }
}
function useSetup(j) { // → true if the starting figures were filled in
  let seeded = false;
  if (!S.open && !S.tx.length && !S.owed.length && j.o && typeof j.o.a === "number" && /^\d{4}-\d\d$/.test(j.o.m)) {
    S.open = { month: j.o.m, amt: j.o.a };
    S.owed = (Array.isArray(j.r) ? j.r : []).filter(r => r && r.amt > 0).map(r => ({ id: uid(), who: r.who || "", what: r.what || "", amt: r.amt, exp: isDay(r.exp) ? r.exp : "", t: Date.now() }));
    seeded = true;
  }
  Object.assign(syncCfg(), { secret: j.s, on: 1 }); delete UI.sync.err; saveUI(); if (seeded) save(); paintSync(); return seeded;
}
