#!/usr/bin/env python3
"""Money Log in plain text, for the coach: python3 ~/money-sync/summarize.py [file.json] [--json]
Reads ~/money-sync/money-latest.json. Same maths as core.js (tests/receiver.mjs checks the two agree). Read only."""
import json, sys
from datetime import date
from pathlib import Path

MON = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()
rs = lambda n: ("-" if n < 0 else "") + f"Rs {abs(round(n)):,}"


def after(m):
    y, n = map(int, m.split("-")); return f"{y + 1}-01" if n == 12 else f"{y}-{n + 1:02d}"


def summary(d, today):
    cur, tx, sign = today[:7], d["tx"], lambda t: t["amt"] if t["type"] == "Income" else -t["amt"]
    start = d.get("open") or {"month": cur, "amt": 0}
    keys = [t["d"][:7] for t in tx] + [start["month"], cur]
    bal, m, end, months = start["amt"] - sum(sign(t) for t in tx if t["d"][:7] < start["month"]), min(keys), max(keys), []
    while m <= end:
        mine = [t for t in tx if t["d"][:7] == m]
        inc = sum(t["amt"] for t in mine if t["type"] == "Income"); out = sum(t["amt"] for t in mine if t["type"] == "Expense")
        state = "ahead" if m > cur else "now" if m == cur else "quiet" if not mine else "grew" if inc >= out else "shrank"
        months.append({"month": m, "opening": bal, "income": inc, "expenses": out, "change": inc - out, "closing": bal + inc - out, "entries": len(mine), "state": state})
        bal += inc - out; m = after(m)
    run = 0
    for x in months:
        run = run + 1 if x["state"] == "grew" else 0 if x["state"] == "shrank" else run
    got = lambda o: sum(t["amt"] for t in tx if t.get("rid") == o["id"] and t["type"] == "Income")
    owed = [{**o, "left": max(0, o["amt"] - got(o))} for o in d.get("owed", [])]
    now = next(x for x in months if x["month"] == cur)
    cats = {}
    for t in tx:
        if t["type"] == "Expense" and t["d"][:7] == cur:
            cats[t["cat"]] = cats.get(t["cat"], 0) + t["amt"]
    return {"today": today, "set_up": bool(d.get("open")), "cash": now["closing"], "owed": sum(o["left"] for o in owed), "streak": run, "this_month": now, "months": months,
            "spending": dict(sorted(cats.items(), key=lambda c: -c[1])), "open_owed": [o for o in owed if o["left"] > 0], "last_entry": max((t["d"] for t in tx), default=None)}


if __name__ == "__main__":
    here = Path(__file__).resolve().parent
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    f = Path(args[0]) if args else here / "money-latest.json"
    if not f.exists():
        sys.exit(f"Nothing synced yet: {f} doesn't exist. The setup code hasn't been pasted into the app.")
    s = summary(json.loads(f.read_text()), date.today().isoformat())
    if "--json" in sys.argv:
        print(json.dumps(s, indent=1, ensure_ascii=False)); sys.exit()
    n = s["this_month"]
    print(f"Cash {rs(s['cash'])} · owed to him {rs(s['owed'])} · green months in a row {s['streak']} · last entry {s['last_entry'] or 'none yet'}")
    print(f"This month: {rs(n['opening'])} -> {rs(n['closing'])}, change {rs(n['change'])} (in {rs(n['income'])}, out {rs(n['expenses'])}, {n['entries']} entries)")
    for x in s["months"]:
        if x["state"] in ("grew", "shrank", "quiet"):
            print(f"  {MON[int(x['month'][5:]) - 1]} {x['month'][:4]}: {rs(x['opening'])} -> {rs(x['closing'])}  {x['state'] if x['state'] != 'quiet' else 'nothing logged'}")
    if s["spending"]:
        print("Spending: " + ", ".join(f"{c} {rs(a)}" for c, a in list(s["spending"].items())[:6]))
    for o in s["open_owed"]:
        print(f"Owed: {o.get('who') or '(no name)'} · {o.get('what') or ''} · {rs(o['left'])} left" + (f" · expected {o['exp']}" + (" LATE" if o["exp"] < s["today"] else "") if o.get("exp") else ""))
