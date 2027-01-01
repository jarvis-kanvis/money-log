// The maths, in plain Node. node tests/core.mjs
import { createRequire } from "node:module"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), m = { exports: {} }; new Function("module", fs.readFileSync(path.join(root, "core.js"), "utf8"))(m); const C = m.exports;
let fails = 0, n = 0; const eq = (a, b, msg) => { n++; const good = JSON.stringify(a) === JSON.stringify(b); if (!good) fails++; console.log(`  ${good ? "✓" : "✗"} ${msg}${good ? "" : `: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`}`) };
const T = (d, type, amt, x = {}) => ({ id: d + type + amt + (x.rid || ""), d, type: type === "+" ? "Income" : "Expense", cat: "Other", amt, note: "", ...x });
const S0 = (tx = [], owed = []) => C.migrate({ open: { month: "2027-01", amt: 100000 }, tx, owed });

let R = C.rollup(S0(), "2027-01-01");
eq(R.length, 12, "twelve months"); eq(R.every(x => x.opening === 100000 && x.closing === 100000 && x.change === 0), true, "no transactions: every month opens and closes at the starting balance (no double count)");
eq(R.some(x => x.state === "shrank"), false, "and no month is red"); eq(C.streak(R), { run: 0, best: 0 }, "and no streak is claimed");

const s = S0([T("2027-01-05", "+", 50000), T("2027-01-06", "-", 20000), T("2027-02-01", "-", 9000), T("2027-04-02", "+", 10), T("2027-04-02", "-", 10), T("2027-05-10", "+", 700)]);
R = C.rollup(s, "2027-06-15");
eq(R.slice(0, 6).map(x => [x.opening, x.closing, x.state]), [[100000, 130000, "grew"], [130000, 121000, "shrank"], [121000, 121000, "quiet"], [121000, 121000, "grew"], [121000, 121700, "grew"], [121700, 121700, "now"]], "opening → closing chains; level counts as green; an empty month is quiet");
eq(C.streak(R), { run: 2, best: 2 }, "streak counts finished green months only, and a red month resets it");
eq(C.streak(C.rollup(S0([T("2027-01-05", "+", 5), T("2027-03-05", "+", 5)]), "2027-04-01")), { run: 2, best: 2 }, "a month with nothing logged doesn't break the streak");
eq(C.thisMonth(C.rollup(s, "2028-02-10"), "2028-02-10").closing, 121700, "carries on into the next year"); eq(C.rollup(s, "2028-02-10").at(-1).m, "2028-12", "to December of it");
R = C.rollup(S0([T("2026-12-20", "-", 3000), T("2026-11-02", "+", 1000)]), "2027-01-02");
eq(R.slice(0, 3).map(x => [x.m, x.opening, x.closing]), [["2026-11", 102000, 103000], ["2026-12", 103000, 100000], ["2027-01", 100000, 100000]], "older months are worked out backwards; cash now doesn't move");

const o = { id: "a", who: "Client", what: "", amt: 50000, exp: "2027-01-10" };
eq(C.owedTotal(S0([], [o])), 50000, "owed is counted"); eq(C.thisMonth(C.rollup(S0([], [o]), "2027-01-02"), "2027-01-02").closing, 100000, "but isn't cash");
const part = S0([T("2027-01-05", "+", 20000, { rid: "a" })], [o]); eq([C.owedTotal(part), C.rollup(part, "2027-01-06")[0].closing], [30000, 120000], "a part payment moves from owed to cash exactly once");
eq(C.owedTotal(S0([T("2027-01-05", "+", 60000, { rid: "a" })], [o])), 0, "paying more than owed never goes negative");
eq(C.daily(S0([T("2027-01-02", "+", 5), T("2027-01-03", "-", 2)]), { m: "2027-01", opening: 100 }, "2027-01-04"), [100, 105, 103, 103], "cash per day");
const c = (x, d = "2027-01-10") => C.coach(x, d);
eq(/back to green/.test(c(S0([T("2027-01-09", "-", 500)]))), true, "coaching: behind"); eq(/you're owed brings January/.test(c(S0([T("2027-01-09", "-", 500)], [o]))), true, "coaching: behind, but owed enough");
eq(/Client was due 10 January/.test(c(S0([T("2027-01-12", "+", 500)], [o]), "2027-01-12")), true, "coaching: overdue"); eq(/Rs 22 a day/.test(c(S0([T("2027-01-10", "+", 500)]))), true, "coaching: room left per day"); eq(/Nothing logged for 5 days/.test(c(S0([T("2027-01-05", "+", 500)]))), true, "coaching: gone quiet");
const old = { tx: [], future: 1 }; eq(C.migrate(old).future, 1, "migration keeps fields it doesn't know"); eq(C.migrate({ v: 9, tx: [] }).v, 9, "and never lowers the version");
eq([C.isBackup({ tx: [T("2027-01-01", "+", 1)] }), C.isBackup({ log: {} }), C.isBackup({ tx: [{ d: "x" }] }), C.isBackup({ tx: [T("2027-02-30", "+", 1)] })], [true, false, false, false], "backups are checked before import");
eq([C.rs(-1500), C.plus(1500), C.plus(0), C.short(12400), C.short(-1500), C.short(2500000)], ["−Rs 1,500", "+Rs 1,500", "Rs 0", "+12k", "−1.5k", "+2.5M"], "number formats");

// two-way sync
const P = (o = {}) => C.migrate({ open: { month: "2027-01", amt: 1, m: 5 }, ...o }), X = (id, m, amt = 1) => ({ id, d: "2027-01-02", type: "Expense", cat: "Other", amt, note: "", m }), ids = l => l.tx.map(t => t.id + t.amt), del = (id, m) => ({ id, del: true, m }), NOW = 1e6;
eq(C.migrate({ tx: [{ d: "2027-01-02", t: 7 }, { id: "a", t: 9 }], owed: [{ id: "o" }], open: { month: "2027-01", amt: 1 } }), { tx: [{ d: "2027-01-02", t: 7, id: "v1-2027-01-02-7-0", m: 7 }, { id: "a", t: 9, m: 9 }], owed: [{ id: "o", m: 1 }], open: { month: "2027-01", amt: 1, m: 1 }, cur: "PKR", gone: [], v: 2 }, "v1 logs get ids and times, the same ones every time");
eq(ids(C.merge(P({ tx: [X("b", 2)] }), P({ tx: [X("a", 1)] }), NOW)), ["a1", "b1"], "merge: entries on one side only are kept"); eq([ids(C.merge(P({ tx: [X("a", 3, 9)] }), P({ tx: [X("a", 2)] }), NOW)), ids(C.merge(P({ tx: [X("a", 2, 9)] }), P({ tx: [X("a", 3)] }), NOW)), ids(C.merge(P({ tx: [X("a", 2, 9)] }), P({ tx: [X("a", 2)] }), NOW))], [["a9"], ["a1"], ["a1"]], "the later change wins, from either side; the phone on a tie");
let g = C.merge(P({ gone: [del("a", 5)] }), P({ tx: [X("a", 4)] }), NOW); eq([g.tx, g.gone], [[], [del("a", 5)]], "a later delete wins and is remembered"); g = C.merge(P({ gone: [del("a", 5)] }), P({ tx: [X("a", 6)] }), NOW); eq([ids(g), g.gone], [["a1"], []], "an edit after the delete brings it back"); eq(C.merge(P({ gone: [del("a", 5)] }), P(), 5 + 91 * 864e5).gone, [], "tombstones go after 90 days");
g = C.merge(P({ cur: "USD", open: { month: "2027-01", amt: 7, m: 8 } }), P(), NOW); eq([g.open.amt, g.cur], [7, "USD"], "starting balance and currency: the later one"); eq(C.merge(P(), P({ open: null }), NOW).open.amt, 1, "no starting balance never beats one");
const was = P({ tx: [X("same", 5), X("edit", 2e6), X("drop", 5)] }), now2 = P({ tx: [X("same", 5), X("edit", 2e6, 3)] }); now2.tx.push({ ...X("new"), m: undefined }); const is = C.stamp(now2, was, NOW); eq([is.tx.map(t => t.m), is.gone], [[5, 2e6 + 1, NOW], [del("drop", NOW)]], "saving: only what changed gets a new time, always past the old one, and a removed entry leaves a tombstone");
console.log(`core: ${n - fails} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
