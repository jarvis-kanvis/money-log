#!/usr/bin/env python3
"""Coach sync receiver: keeps the Money Log in ~/money-sync/ the same as the phone's. Standard library only.

  POST /push   the phone's full log, merged into the stored one entry by entry (merge below, same as core.js)
  GET  /pull   the stored log, or null if there is none yet

  <dir>/money-latest.json        the newest log, same shape as Export backup
  <dir>/history/<time>.json      every version, one file per change
  <dir>/last-push.json           when the last push arrived and what became of it
  <dir>/secret                   shared secret (mode 600), created by install.sh

Listens on 127.0.0.1 only; tunnel.py puts a public HTTPS address in front. Both need the X-Coach-Secret header.
add-entry.py is how the log is changed from this Mac."""
import fcntl, hmac, json, os, sys, tempfile, threading, time
from contextlib import contextmanager
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

DIR = Path(os.environ.get("MONEY_SYNC_DIR", Path.home() / "money-sync"))
PORT = int(os.environ.get("MONEY_SYNC_PORT", "8796"))
ORIGINS = set(filter(None, os.environ.get("MONEY_SYNC_ORIGINS", "https://jarvis-kanvis.github.io").split(",")))
LATEST, HISTORY, LAST = DIR / "money-latest.json", DIR / "history", DIR / "last-push.json"
MAX = 20 * 1024 * 1024
LOCK = threading.Lock()
DATA_V, KEEP_GONE = 2, 90 * 86400 * 1000


def secret():
    try:
        return (DIR / "secret").read_text().strip()
    except OSError:
        return ""


def write(path, text):  # atomic: a reader never sees half a file
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".tmp-")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(text); f.flush(); os.fsync(f.fileno())
    os.replace(tmp, path)


def is_log(d):
    return isinstance(d, dict) and isinstance(d.get("tx"), list) and isinstance(d.get("owed", []), list) and (d.get("open") is None or isinstance(d["open"], dict))


def entries(d):
    return len(d["tx"]) if is_log(d) else 0


def migrate(d):
    """Fills in what an older log lacks, with the same values as migrate() in core.js. Changes d."""
    d["cur"] = d.get("cur") or "PKR"
    for k in ("tx", "owed", "gone"):
        if not isinstance(d.get(k), list):
            d[k] = []
    for k in ("tx", "owed"):
        for i, x in enumerate(d[k]):
            x["id"] = x.get("id") or f"v1-{x.get('d') or ''}-{x.get('t') or 0}-{i}"
            x["m"] = x.get("m") or x.get("t") or 1
    d["open"] = d.get("open") or None
    if d["open"]:
        d["open"]["m"] = d["open"].get("m") or 1
    d["v"] = max(DATA_V, d.get("v") or 0)
    return d


def merge(mini, phone, now):
    """One log out of two: for each id the larger m wins, a tombstone included; on a tie the phone wins. Mirrors merge() in core.js."""
    gone, ids, out = {}, set(), {**mini, **phone, "v": max(mini["v"], phone["v"])}
    for g in mini["gone"] + phone["gone"]:
        gone[g["id"]] = max(g["m"], gone.get(g["id"], 0))
    for k in ("tx", "owed"):
        best = {}
        for x in phone[k] + mini[k]:
            if x["id"] not in best or x["m"] > best[x["id"]]["m"]:
                best[x["id"]] = x
        out[k] = [x for x in best.values() if gone.get(x["id"], -1) < x["m"]]
        ids |= {x["id"] for x in out[k]}
    start = mini if not phone["open"] or (mini["open"] and mini["open"]["m"] > phone["open"]["m"]) else phone
    out["open"], out["cur"] = start["open"], start["cur"]
    out["gone"] = [{"id": i, "del": True, "m": m} for i, m in gone.items() if i not in ids and now - m < KEEP_GONE]
    return out


def would_lose(new, old):
    """A fresh install has nothing to say about the real log: no transactions (and none deleted) over some, or nothing set up over something set up."""
    if not is_log(old) or new.get("gone"):
        return False
    if entries(new) == 0 and entries(old) > 0:
        return True
    return not (new["tx"] or new.get("owed") or new.get("open")) and bool(old.get("owed") or old.get("open"))


@contextmanager
def locked():
    """One change at a time, across this server's threads and add-entry.py."""
    with LOCK, open(DIR / ".lock", "a") as f:
        fcntl.flock(f, fcntl.LOCK_EX)  # released when the file closes
        yield


def read_latest():
    """(text, log), or (None, None) before the first push. Damaged or unreadable raises: merging over it would lose it."""
    try:
        text = LATEST.read_text(encoding="utf-8")
    except FileNotFoundError:
        return None, None
    d = json.loads(text)
    if not is_log(d):
        raise ValueError("money-latest.json is not a Money Log")
    return text, d


def put(data, old_text):
    """Store the log and a copy in history/, unless nothing changed. Call it inside locked()."""
    text = json.dumps(data, ensure_ascii=False, indent=1, sort_keys=True)
    if text == old_text:
        return "unchanged"
    HISTORY.mkdir(parents=True, exist_ok=True)
    write(HISTORY / (datetime.now().strftime("%Y%m%d-%H%M%S-%f") + ".json"), text)
    write(LATEST, text)
    return "stored"


def store(data):
    """Merge a push into the stored log. Returns what happened: stored | unchanged | kept-latest."""
    with locked():
        old_text, old = read_latest()
        if would_lose(data, old):
            result = "kept-latest"
        else:
            new = migrate(data)
            result = put(merge(migrate(old), new, int(time.time() * 1000)) if old else new, old_text)
        write(LAST, json.dumps({"at": datetime.now().astimezone().isoformat(timespec="seconds"), "result": result, "entries": entries(data)}))
    return result


class Handler(BaseHTTPRequestHandler):
    server_version, sys_version, timeout = "money-sync", "", 30

    def reply(self, code, body=""):
        raw = json.dumps(body).encode() if body != "" else b""
        self.send_response(code)
        origin = self.headers.get("Origin", "")
        if origin in ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "content-type, x-coach-secret")
            self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Access-Control-Max-Age", "86400")
        self.send_header("Vary", "Origin")
        self.send_header("Cache-Control", "no-store")
        if raw:
            self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        if raw:
            self.wfile.write(raw)

    def do_OPTIONS(self):
        self.reply(204)

    def allowed(self):
        want = secret()
        return bool(want) and hmac.compare_digest(want.encode(), self.headers.get("X-Coach-Secret", "").encode("utf-8", "replace"))

    def do_GET(self):
        path = self.path.split("?")[0]
        if path in ("/health", "/ping"):  # tells you it's up, and nothing about the money
            return self.reply(200, {"ok": True, "service": "money-sync"})
        if path != "/pull":
            return self.reply(404, {"ok": False})
        if not self.allowed():
            return self.reply(401, {"ok": False, "error": "secret"})
        try:
            log = read_latest()[1]
        except (OSError, ValueError) as e:
            print("pull failed:", type(e).__name__, file=sys.stderr, flush=True); return self.reply(500, {"ok": False, "error": "disk"})
        self.reply(200, log)

    def do_POST(self):
        if self.path.split("?")[0] != "/push":
            self.close_connection = True; return self.reply(404, {"ok": False})
        if not self.allowed():
            self.close_connection = True; return self.reply(401, {"ok": False, "error": "secret"})
        try:
            n = int(self.headers.get("Content-Length", ""))
        except ValueError:
            n = -1
        if not 0 < n <= MAX:
            self.close_connection = True; return self.reply(413 if n > MAX else 411, {"ok": False, "error": "size"})
        try:
            data = json.loads(self.rfile.read(n))["data"]
            if not is_log(data):
                raise ValueError
        except (ValueError, KeyError, TypeError):
            return self.reply(400, {"ok": False, "error": "not a Money Log backup"})
        try:
            result = store(data)
        except (OSError, ValueError, KeyError, TypeError, AttributeError) as e:
            print("store failed:", type(e).__name__, file=sys.stderr, flush=True); return self.reply(500, {"ok": False, "error": "disk"})
        self.reply(200, {"ok": True, "result": result, "entries": entries(data)})

    def log_message(self, fmt, *args):
        print(datetime.now().isoformat(timespec="seconds"), self.command, self.path.split("?")[0], *args[1:2], flush=True)


if __name__ == "__main__":
    os.umask(0o077); DIR.mkdir(parents=True, exist_ok=True)
    if not secret():
        sys.exit(f"No secret in {DIR / 'secret'}. Run tools/sync/install.sh")
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print("listening on 127.0.0.1:%d, writing to %s" % (srv.server_port, DIR), flush=True)
    srv.serve_forever()
