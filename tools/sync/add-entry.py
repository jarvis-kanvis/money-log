#!/usr/bin/env python3
"""Change the Money Log from this Mac. The phone gets it the next time the app opens or comes to the front. Standard library only.

  add-entry.py 450 "Food & Dining" "Chai"                        an expense today
  add-entry.py 50000 Freelance "Logo work" --income --date 2027-01-05
  add-entry.py --list [N]                                        the last N entries (10) with their ids
  add-entry.py --edit ID [--amount 500] [--category Groceries] [--note "..."] [--date 2027-01-04] [--income | --expense]
  add-entry.py --delete ID

Adding the same entry twice (day, type, category, amount and note) is refused unless --again says it really happened twice.
It writes money-latest.json in MONEY_SYNC_DIR (default ~/money-sync) under the receiver's lock, with a copy in history/."""
import argparse, re, secrets, sys, time
from datetime import date
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import receiver as R

CATS = {  # the app's own lists, core.js. tests/receiver.mjs checks they match
    "Income": ["Salary/Revenue", "Freelance", "Received (owed)", "Gift", "Other"],
    "Expense": ["Food & Dining", "Groceries", "Transport/Fuel", "Rent/Housing", "Utilities/Bills", "Subscriptions", "Shopping", "Health", "Travel", "Entertainment", "Education", "Family/Giving", "Savings/Investment", "Fees/Charges", "Other"]}


def amount(s):
    if not re.fullmatch(r"\d{1,9}(\.\d{1,2})?", s.replace(",", "")) or float(s.replace(",", "")) <= 0:
        raise argparse.ArgumentTypeError("a positive number, e.g. 2500")
    n = float(s.replace(",", "")); return int(n) if n == int(n) else n


def day(s):
    try:
        ok = date.fromisoformat(s).isoformat() == s
    except ValueError:
        ok = False
    if not ok:
        raise argparse.ArgumentTypeError("a real date, e.g. 2027-01-05")
    return s


def line(t):
    return f"{t['id']}  {t['d']}  {t['type']:7}  {t['amt']:>10,}  {t['cat']}" + (f"  · {t['note']}" if t.get("note") else "")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("amt", nargs="?", type=amount, metavar="AMOUNT"); p.add_argument("cat", nargs="?", metavar="CATEGORY"); p.add_argument("text", nargs="?", metavar="NOTE")
    what = p.add_mutually_exclusive_group()
    what.add_argument("--list", nargs="?", type=int, const=10, metavar="N"); what.add_argument("--edit", metavar="ID"); what.add_argument("--delete", metavar="ID")
    kind = p.add_mutually_exclusive_group()
    kind.add_argument("--income", dest="type", action="store_const", const="Income"); kind.add_argument("--expense", dest="type", action="store_const", const="Expense")
    p.add_argument("--date", type=day); p.add_argument("--amount", type=amount); p.add_argument("--category"); p.add_argument("--note"); p.add_argument("--again", action="store_true")
    a = p.parse_args()
    adding = a.list is None and not a.edit and not a.delete
    if adding and (a.amt is None or not a.cat):
        p.error("say how much and which category, or use --list, --edit or --delete")
    if not adding and a.amt is not None:
        p.error("to change an entry use --amount, --category and --note")
    if not R.LATEST.exists():
        sys.exit(f"No log in {R.DIR} yet: the phone has never synced")

    with R.locked():
        old_text, d = R.read_latest(); R.migrate(d)
        if a.list is not None:
            for t in sorted(d["tx"], key=lambda t: (t["d"], t.get("t") or 0))[-max(1, a.list):]:
                print(line(t))
            return
        now = int(time.time() * 1000)
        if adding:
            t = {"id": "mini-" + secrets.token_hex(6), "d": a.date or date.today().isoformat(), "type": a.type or "Expense", "cat": a.cat, "amt": a.amt, "note": (a.note or a.text or "").strip()[:80], "t": now, "m": now}
            twin = next((x for x in d["tx"] if all(x.get(k) == t[k] for k in ("d", "type", "cat", "amt", "note"))), None)
            if twin and not a.again:
                sys.exit("Already there, nothing added (--again if it happened twice): " + line(twin))
            d["tx"].append(t)
        else:
            t = next((x for x in d["tx"] if x["id"] == (a.edit or a.delete)), None)
            if not t:
                sys.exit("No entry with that id. --list shows them")
            m = max(now, t["m"] + 1)  # past the copy it replaces, even if the phone's clock runs ahead
            if a.delete:
                d["tx"].remove(t); d["gone"].append({"id": t["id"], "del": True, "m": m})
            else:
                new = {"amt": a.amount, "cat": a.category, "note": None if a.note is None else a.note.strip()[:80], "d": a.date, "type": a.type}
                new = {k: v for k, v in new.items() if v is not None}
                if not new:
                    sys.exit("Nothing to change: give --amount, --category, --note, --date, --income or --expense")
                t.update(new, m=m)
        if (adding or a.category or a.type) and t["cat"] not in CATS[t["type"]]:
            sys.exit(f"{t['type']} has no category {t['cat']!r}. Pick one of: " + ", ".join(CATS[t["type"]]))
        if (adding or a.date) and t["d"] > date.today().isoformat():
            sys.exit("That date is in the future. Log it when it happens")
        R.put(d, old_text)
    print(("Added " if adding else "Deleted " if a.delete else "Changed ") + line(t))


if __name__ == "__main__":
    main()
