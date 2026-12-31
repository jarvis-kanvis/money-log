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
| `open` | `{month:"2027-01", amt}`: cash at the **start** of that month. Never also a transaction, or it would count twice. |
| `tx[]` | `{id, d, type:"Income"\|"Expense", cat, amt, note, t, rid?}`: `amt` is always positive. |
| `owed[]` | `{id, who, what, amt, exp, t}`: money owed to the user. |

- A month opens at the previous closing; closing = opening + income − expenses. Change ≥ 0 is green.
- The streak counts **finished** green months. A month with nothing logged neither adds to it nor breaks it; a red one resets it.
- Money received for something owed is one Income transaction with `rid` = the owed id (part payments work). What's left is worked out from those, never stored. Deleting the transaction reopens it.
- Transactions older than `open.month` don't change cash today (the starting balance already includes them); those months are worked out backwards.
- Migrations only add. Every write goes through `save()`, which refuses to drop more than one transaction at once. Safety copies: `moneylog.v1.backup` (last good log), `moneylog.v1.unreadable` (damaged text, set aside). Settings, including the sync secret, are in `moneylog.ui` and are in no export and no push.

## Coach sync
The app POSTs its full log to the user's own Mac 2.5 s after a change, on open and on leaving, and retries what failed. Same design as Lift Log, with its own folder, port (8796), secret and LaunchAgents (`me.kanvis.money-sync`, `me.kanvis.money-tunnel`).

- `tools/sync/install.sh` installs it into `~/money-sync/`. Safe to run again.
- `receiver.py` listens on 127.0.0.1 only and needs the secret header. `tunnel.py` gives it a public HTTPS address through a cloudflared quick tunnel. That address changes on restart, so it's committed to `sync-endpoint.json` on `main` (**pull before you push**).
- The setup code (`~/money-sync/setup-code.txt`, starts with `ML1.`) holds the secret and the starting figures. Paste it once in the **installed** app: Safari and the installed app keep separate data. It never overwrites a phone that's already set up.

For the coach:
- `python3 ~/money-sync/summarize.py` prints cash, change, streak, months, spending and overdue receivables (`--json` for data).
- `~/money-sync/money-latest.json` is the raw log, `last-push.json` says when it arrived, `history/` keeps every version.
- A log with 0 transactions never replaces one that has some (`"result": "kept-latest"`), so a reinstalled app can't wipe it. The app then says so. The one side effect: deleting the only transaction on purpose isn't mirrored until the next one is added.

## Develop
- `npm i && npx playwright install webkit && npm test`: every suite side by side, about 30 s. Logs in `tests/out/`. Tests use invented figures and a throwaway receiver, never `~/money-sync`.
- `SEED=~/money-sync/seed.json npm test` also checks the private starting figures. `node tests/shots.mjs` writes `shots/` (gitignored).
- **Deploy**: bump `VERSION` in `sw.js` and `APP_V` in `app.js`, `git pull --rebase`, push to `main` (GitHub Pages).
- Font: [Figtree](https://github.com/erikdkennedy/figtree), OFL, self-hosted.
