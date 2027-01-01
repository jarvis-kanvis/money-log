# Money Log

A personal finance log for iPhone, installed from the browser (PWA). One rule: **end every month with at least what it started with.**
Live: https://jarvis-kanvis.github.io/money-log/

- **Home**: cash now, this month against its starting line, one coaching line, the streak of green months, the year in bars, money owed.
- **Add**: digits, a category, Save. Things logged more than once before are offered as they were ("Again"), which makes them two taps.
- **History**: months with opening → closing, and every transaction. Tap one to edit or delete it.
- **Insights**: where money went and came from per month, spending by month, money owed.
- Settings (top right on Home): look, match my real balance, starting balance, Coach sync, export and import.

Static files, no build step, no account, no server. **This repo is public: never commit real balances, screenshots of real data, or the sync secret.**
Starting figures travel in the private setup code instead.

## Data
On the phone, in `localStorage["moneylog.v1"]`; Export gives the same shape.

| Key | What |
| --- | --- |
| `open` | `{month:"2027-01", amt, m}`: cash at the **start** of that month. Never also a transaction, or it would count twice. |
| `tx[]` | `{id, d, type:"Income"\|"Expense", cat, amt, note, t, rid?, m}`: `amt` is always positive. |
| `owed[]` | `{id, who, what, amt, exp, t, m}`: money owed to the user. |
| `gone[]` | `{id, del:true, m}`: a tombstone for everything deleted from `tx` or `owed`, kept 90 days. |

`m` is when that item last changed (epoch ms). `save()` sets it by comparing with what was stored, so no screen has to.

- A month opens at the previous closing; closing = opening + income − expenses. Change ≥ 0 is green.
- The streak counts **finished** green months. A month with nothing logged neither adds to it nor breaks it; a red one resets it.
- Money received for something owed is one Income transaction with `rid` = the owed id (part payments work). What's left is worked out from those, never stored. Deleting the transaction reopens it.
- Transactions older than `open.month` don't change cash today (the starting balance already includes them); those months are worked out backwards.
- Migrations only add. Every write goes through `save()`, which refuses to drop more than one entry at once. Safety copies: `moneylog.v1.backup` (last good log), `moneylog.v1.unreadable` (damaged text, set aside). Settings, including the sync secret, are in `moneylog.ui` and are in no export and no push.

## Coach sync
Two-way: the phone and the user's own Mac both change the log, and both end up with the same one. The app syncs on open, when it comes to the front, 2.5 s after a change and when it's back online; on leaving it only sends. What failed is retried. Same design as Lift Log, with its own folder, port (8796), secret and LaunchAgents (`me.kanvis.money-sync`, `me.kanvis.money-tunnel`).

**The merge** (last write wins, per entry): `GET /pull` the Mac's log → `merge()` with the phone's → store and show it → `POST /push` it back. The receiver merges every push the same way instead of storing it as is, so nothing logged on the Mac in between, or while an old version of the app is still running, is overwritten.
- Per `id` the copy with the larger `m` wins. Entries on one side only are kept. A tombstone with the larger `m` is a deletion; an edit made after it brings the entry back.
- Equal `m`, different content: the phone wins. That only happens with v1 entries, which got `m` from their creation time.
- Starting balance: the larger `m`; the currency goes with it. A phone that never synced takes the Mac's, and drops the receivables its setup code filled in, because the Mac already has them.
- A new `m` is always larger than the one it replaces, so a slow clock can't make a newer change lose.
- `merge()` is in `core.js` and in `receiver.py`; `tests/receiver.mjs` runs both on random logs and compares.
- App version 1.0.0 knows no tombstones: something deleted in it after the receiver was updated comes back once. Delete it again in the new version.

- `tools/sync/install.sh` installs it into `~/money-sync/`. Safe to run again.
- `receiver.py` listens on 127.0.0.1 only. `POST /push` and `GET /pull` need the `X-Coach-Secret` header; `/health` says it's up and nothing else. `tunnel.py` gives it a public HTTPS address through a cloudflared quick tunnel. That address changes on restart, so it's committed to `sync-endpoint.json` on `main` (**pull before you push**).
- The setup code (`~/money-sync/setup-code.txt`, starts with `ML1.`) holds the secret and the starting figures. Paste it once in the **installed** app: Safari and the installed app keep separate data. It never overwrites a phone that's already set up.

For the coach:
- `python3 ~/money-sync/summarize.py` prints cash, change, streak, months, spending and overdue receivables (`--json` for data).
- `add-entry.py` changes the log from the Mac; the phone has it the next time the app opens or comes to the front. Never edit `money-latest.json` by hand: without a new `m` the phone's copy wins.
  ```
  python3 ~/money-sync/add-entry.py 450 "Food & Dining" "Chai"          # an expense today; --income, --date 2027-01-05
  python3 ~/money-sync/add-entry.py --list                              # the last 10, with ids
  python3 ~/money-sync/add-entry.py --edit ID --amount 500              # also --category --note --date --income --expense
  python3 ~/money-sync/add-entry.py --delete ID
  ```
  It only takes the app's own categories, and refuses an identical entry (same day, type, category, amount, note) unless `--again`.
- `~/money-sync/money-latest.json` is the raw log, `last-push.json` says when it arrived, `history/` keeps every version.
- A push with 0 transactions and no tombstones changes nothing when the Mac has some (`"result": "kept-latest"`), so an empty app can't wipe the log. A reinstalled app gets it back on its first sync.

## Develop
- `npm i && npx playwright install webkit && npm test`: every suite side by side, about 30 s. Logs in `tests/out/`. Tests use invented figures and a throwaway receiver, never `~/money-sync`.
- `SEED=~/money-sync/seed.json npm test` also checks the private starting figures. `node tests/shots.mjs` writes `shots/` (gitignored).
- **Deploy**: bump `VERSION` in `sw.js` and `APP_V` in `app.js`, `git pull --rebase`, push to `main` (GitHub Pages).
- Font: [Figtree](https://github.com/erikdkennedy/figtree), OFL, self-hosted.
