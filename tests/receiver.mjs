// The receiver and the coach's summary, against a throwaway folder. node tests/receiver.mjs
import fs from "node:fs"; import path from "node:path"; import { execFileSync } from "node:child_process"; import { receiver, base, tx, sample, ROOT } from "./lib.mjs";
let fails = 0, n = 0; const ok = (c, m) => { n++; if (!c) fails++; console.log(`  ${c ? "✓" : "✗"} ${m}`) };
const r = await receiver("https://jarvis-kanvis.github.io"), push = (data, h = {}) => fetch(r.url, { method: "POST", headers: { "content-type": "application/json", "x-coach-secret": "test-secret", ...h }, body: JSON.stringify({ data }) }).then(async x => [x.status, await x.json()]);
const L = "money-latest.json", hist = () => fs.readdirSync(path.join(r.dir, "history")).length, full = base([tx("2027-01-02", "Expense", "Other", 10)], [{ id: "a", amt: 5 }]), empty = { v: 1, tx: [], owed: [], open: null };
ok((await push(full, { "x-coach-secret": "nope" }))[0] === 401 && !r.read(L), "a wrong secret stores nothing"); ok((await push({ log: {} }))[0] === 400 && !r.read(L), "a Lift Log or other payload is refused");
ok((await push(empty))[1].result === "stored", "first push is stored"); ok((await push(base()))[1].result === "stored" && r.read(L).open.amt === 100000, "set up with no transactions yet: stored");
ok((await push(empty))[1].result === "kept-latest" && r.read(L).open, "a fresh install doesn't replace a set-up log"); ok((await push(full))[1].entries === 1, "transactions are stored");
ok((await push(base()))[1].result === "kept-latest" && r.read(L).tx.length === 1, "0 transactions never replace some"); const h = hist(); ok((await push(full))[1].result === "unchanged" && hist() === h, "the same log again adds no history");
ok((fs.statSync(path.join(r.dir, L)).mode & 0o777) === 0o600, "only this user can read the file");
const get = await fetch(r.url.replace("/push", "/health")); ok(JSON.stringify(await get.json()) === '{"ok":true,"service":"money-sync"}', "health says it's up and nothing else"); ok((await fetch(r.url.replace("/push", "/" + L))).status === 404, "the log can't be read over the network");
const cors = async o => (await fetch(r.url, { method: "OPTIONS", headers: { origin: o } })).headers.get("access-control-allow-origin"); ok(await cors("https://jarvis-kanvis.github.io") && !await cors("https://evil.example"), "only the app's own site may push from a browser");
r.clean();
// summarize.py agrees with core.js
const f = path.join(ROOT, "tests/out/sample.json"); fs.mkdirSync(path.dirname(f), { recursive: true }); const S = sample(); S.tx.push(tx("2026-12-20", "Expense", "Other", 700)); fs.writeFileSync(f, JSON.stringify(S));
const m = { exports: {} }; new Function("module", fs.readFileSync(path.join(ROOT, "core.js"), "utf8"))(m); const C = m.exports;
const py = JSON.parse(execFileSync("/usr/bin/python3", ["-c", "import sys,json;sys.path.insert(0,'tools/sync');sys.dont_write_bytecode=True;import summarize as s;print(json.dumps(s.summary(json.load(open(sys.argv[1])),'2027-05-14')))", f], { cwd: ROOT })), R = C.rollup(S, "2027-05-14").filter(x => x.state !== "ahead");
ok(JSON.stringify(py.months.map(x => [x.month, x.opening, x.closing, x.state])) === JSON.stringify(R.map(x => [x.m, x.opening, x.closing, x.state])) && py.streak === C.streak(R).run && py.owed === C.owedTotal(S), "the coach's summary matches the app, month by month");
console.log(`receiver: ${n - fails} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
