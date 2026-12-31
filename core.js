"use strict";
/* Money Log: the maths. No DOM and no storage in here, so tests/core.mjs runs it in plain Node. tools/sync/summarize.py mirrors it.

   Data (localStorage "moneylog.v1"):
     v      data version
     cur    "PKR"
     open   {month:"2027-01", amt}   cash at the START of that month, or null before setup. It is never also a transaction.
     tx     [{id, d:"2027-01-05", type:"Income"|"Expense", cat, amt, note, t, rid?}]   amt is always positive
     owed   [{id, who, what, amt, exp:"2027-01-20"|"", t}]
   Money that arrives for something owed is one Income transaction whose rid is the owed id. What's still open is worked out from those,
   so it can't be counted twice, and deleting the transaction reopens the amount by itself. */
const DATA_V = 1, RECEIVED = "Received (owed)";
const CATS_IN = ["Salary/Revenue", "Freelance", RECEIVED, "Gift", "Other"];
const CATS_OUT = ["Food & Dining", "Groceries", "Transport/Fuel", "Rent/Housing", "Utilities/Bills", "Subscriptions", "Shopping", "Health", "Travel", "Entertainment", "Education", "Family/Giving", "Savings/Investment", "Fees/Charges", "Other"];
const MON = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const p2 = n => String(n).padStart(2, "0");
const dkey = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const toDate = k => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d || 1, 12) };
const monthOf = k => k.slice(0, 7);
const nextMonth = m => { const [y, n] = m.split("-").map(Number); return n === 12 ? `${y + 1}-01` : `${y}-${p2(n + 1)}` };
const daysIn = m => { const [y, n] = m.split("-").map(Number); return new Date(y, n, 0).getDate() };
const monName = m => MON[+m.slice(5, 7) - 1];
const signed = t => t.type === "Income" ? t.amt : -t.amt;
const total = (a, f) => a.reduce((n, x) => n + f(x), 0);
const isDay = k => typeof k === "string" && /^\d{4}-\d\d-\d\d$/.test(k) && dkey(toDate(k)) === k;
const goodTx = t => !!t && isDay(t.d) && (t.type === "Income" || t.type === "Expense") && typeof t.amt === "number" && isFinite(t.amt) && t.amt > 0;

const EMPTY = () => ({ v: DATA_V, cur: "PKR", open: null, tx: [], owed: [] });
function migrate(d) { // additive only: fills in what's missing, never removes or rewrites anything
  if (!d.cur) d.cur = "PKR";
  if (!Array.isArray(d.tx)) d.tx = [];
  if (!Array.isArray(d.owed)) d.owed = [];
  if (!d.open || typeof d.open.amt !== "number" || !/^\d{4}-\d\d$/.test(d.open.month)) d.open = d.open || null;
  d.v = Math.max(DATA_V, +d.v || 0);
  return d;
}
const isBackup = d => !!d && typeof d === "object" && !Array.isArray(d) && Array.isArray(d.tx) && d.tx.every(goodTx)
  && (d.owed == null || (Array.isArray(d.owed) && d.owed.every(o => o && o.id && typeof o.amt === "number")))
  && (d.open == null || (typeof d.open.amt === "number" && /^\d{4}-\d\d$/.test(d.open.month)));

/* Every month from the first one with data to December of this year (or later, if there is later data).
   state: ahead | now | grew | shrank | quiet (over, but nothing was logged). Growing means change >= 0.
   Transactions older than the starting month don't change cash today: the starting balance already includes them, so those months are worked out backwards. */
function rollup(S, today) {
  const cur = monthOf(today), by = {};
  S.tx.forEach(t => { const m = by[monthOf(t.d)] || (by[monthOf(t.d)] = { inc: 0, exp: 0, n: 0 }); m[t.type === "Income" ? "inc" : "exp"] += t.amt; m.n++ });
  const anchor = S.open ? S.open.month : cur, keys = Object.keys(by).concat(anchor, cur).sort();
  let bal = (S.open ? S.open.amt : 0) - total(S.tx.filter(t => monthOf(t.d) < anchor), signed), m = keys[0];
  const end = [keys[keys.length - 1], cur.slice(0, 4) + "-12"].sort()[1], out = [];
  for (; m <= end; m = nextMonth(m)) {
    const x = by[m] || { inc: 0, exp: 0, n: 0 }, change = x.inc - x.exp;
    out.push({ m, opening: bal, inc: x.inc, exp: x.exp, change, closing: bal + change, n: x.n, state: m > cur ? "ahead" : m === cur ? "now" : !x.n ? "quiet" : change >= 0 ? "grew" : "shrank" });
    bal += change;
  }
  return out;
}
const thisMonth = (R, today) => R.find(x => x.m === monthOf(today));
/* Finished months in a row that grew. This month isn't counted until it's over; a month with nothing logged neither adds nor breaks. */
function streak(R) {
  let run = 0, best = 0;
  R.forEach(x => { if (x.state === "grew") best = Math.max(best, ++run); else if (x.state === "shrank") run = 0 });
  return { run, best };
}
const received = (S, o) => total(S.tx.filter(t => t.rid === o.id && t.type === "Income"), t => t.amt);
const leftOn = (S, o) => Math.max(0, o.amt - received(S, o));
const owedTotal = S => total(S.owed, o => leftOn(S, o));
function byCat(S, m, type) {
  const c = {}; S.tx.forEach(t => { if (t.type === type && monthOf(t.d) === m) c[t.cat] = (c[t.cat] || 0) + t.amt });
  return Object.entries(c).map(([cat, amt]) => ({ cat, amt })).sort((a, b) => b.amt - a.amt || a.cat.localeCompare(b.cat));
}
/* Cash at the end of each day of the month, up to today. */
function daily(S, x, today) {
  const last = x.m === monthOf(today) ? +today.slice(8) : daysIn(x.m), out = []; let bal = x.opening;
  for (let d = 1; d <= last; d++) { bal += total(S.tx.filter(t => t.d === `${x.m}-${p2(d)}`), signed); out.push(bal) }
  return out;
}
const num = n => Math.round(Math.abs(n)).toLocaleString("en-US");
const rs = n => (n < 0 ? "−" : "") + "Rs " + num(n);
const plus = n => (n < 0 ? "−" : n > 0 ? "+" : "") + "Rs " + num(n);
const short = n => { const a = Math.abs(n), s = n < 0 ? "−" : n > 0 ? "+" : ""; return s + (a >= 999500 ? (a / 1e6).toFixed(a >= 1e7 ? 0 : 1) + "M" : a >= 9950 ? Math.round(a / 1e3) + "k" : a >= 1000 ? (a / 1e3).toFixed(1).replace(".0", "") + "k" : Math.round(a)) };

/* One line of coaching for Home. Kind, specific, and always something to do. */
function coach(S, today) {
  const x = thisMonth(rollup(S, today), today), name = monName(x.m), left = daysIn(x.m) - +today.slice(8), end = `${daysIn(x.m)} ${name}`, owe = owedTotal(S);
  const late = S.owed.filter(o => o.exp && o.exp < today && leftOn(S, o) > 0).sort((a, b) => a.exp < b.exp ? -1 : 1)[0];
  if (x.change < 0) {
    const gap = -x.change;
    if (owe >= gap) return `Collecting ${rs(gap)} of the ${rs(owe)} you're owed brings ${name} back to green.`;
    return left ? `${rs(gap)} more in than out by ${end} brings ${name} back to green.` : `Last day of ${name}. ${rs(gap)} coming in today would turn it green.`;
  }
  if (late) return `${late.who || "The money you're owed"} was due ${toDate(late.exp).getDate()} ${monName(late.exp)}. A quick message could bring in ${rs(leftOn(S, late))}.`;
  if (!x.n) return `Log what you spend as it happens. Everything you keep in ${name} counts.`;
  const last = S.tx.reduce((m, t) => t.d > m ? t.d : m, ""), gone = Math.round((toDate(today) - toDate(last)) / 864e5);
  if (gone >= 3) return `Nothing logged for ${gone} days. Add what you remember, rough amounts are fine.`;
  if (!x.change) return `You're level with where ${name} started. Anything you keep from here is growth.`;
  if (!left) return `Last day of ${name}, and you're ahead. Keep it that way tonight.`;
  return `You can spend ${rs(Math.floor(x.change / (left + 1)))} a day and still finish ${name} green.`;
}
if (typeof module !== "undefined") module.exports = { DATA_V, RECEIVED, CATS_IN, CATS_OUT, EMPTY, migrate, isBackup, rollup, thisMonth, streak, received, leftOn, owedTotal, byCat, daily, coach, rs, plus, short, dkey, isDay };
