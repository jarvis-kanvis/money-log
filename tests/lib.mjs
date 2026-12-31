import http from "node:http"; import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { spawn } from "node:child_process"; import { fileURLToPath } from "node:url";
export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const T = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json" };
// over: {"file": () => text} replaces a file; the real sync-endpoint.json is never served, so no test can reach the real receiver
export function serve(over = {}) {
  return new Promise(ok => { const s = http.createServer((q, r) => { const name = decodeURIComponent(q.url.split("?")[0]).replace(/^\//, "") || "index.html", f = path.join(ROOT, name); if (over[name]) { r.writeHead(200, { "content-type": T[path.extname(name)] }); return r.end(over[name]()) } if (name === "sync-endpoint.json" || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end() } r.writeHead(200, { "content-type": T[path.extname(f)] || "text/plain" }); fs.createReadStream(f).pipe(r) }).listen(0, "127.0.0.1", () => ok({ s, url: `http://127.0.0.1:${s.address().port}/`, close: () => { s.closeAllConnections(); s.close() } })) });
}
// A throwaway copy of the real receiver in a temp folder. ~/money-sync is never touched.
export async function receiver(origin = "", port = 0) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "money-test-")); fs.writeFileSync(path.join(dir, "secret"), "test-secret\n");
  const p = spawn("/usr/bin/python3", ["-u", path.join(ROOT, "tools/sync/receiver.py")], { env: { ...process.env, MONEY_SYNC_DIR: dir, MONEY_SYNC_PORT: String(port), MONEY_SYNC_ORIGINS: origin } });
  const got = await new Promise((ok, no) => { p.stdout.on("data", d => { const m = String(d).match(/127\.0\.0\.1:(\d+)/); if (m) ok(+m[1]) }); p.on("exit", () => no(Error("receiver stopped"))) });
  return { dir, port: got, url: `http://127.0.0.1:${got}/push`, read: f => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) } catch (e) { return null } }, stop: () => p.kill(), clean: () => { p.kill(); fs.rmSync(dir, { recursive: true, force: true }) } };
}
export const code = o => "ML1." + Buffer.from(JSON.stringify(o)).toString("base64url");
let i = 0; export const tx = (d, type, cat, amt, note = "", x = {}) => ({ id: "t" + ++i, d, type, cat, amt, note, t: i, ...x });
export const base = (t = [], owed = []) => ({ v: 1, cur: "PKR", open: { month: "2027-01", amt: 100000 }, tx: t, owed });
// invented sample data: five months, one of them red
export function sample() {
  const t = []; [[1, 92000, 71000], [2, 90000, 84000], [3, 60000, 83500], [4, 118000, 76000], [5, 95000, 41000]].forEach(([m, inc, out]) => { const d = x => `2027-0${m}-${String(x).padStart(2, "0")}`;
    t.push(tx(d(1), "Income", "Salary/Revenue", inc, "Studio retainer")); [["Rent/Housing", .42, "Rent", 2], ["Groceries", .2, "Imtiaz", 4], ["Food & Dining", .15, "Kolachi", 6], ["Transport/Fuel", .11, "Fuel", 8], ["Utilities/Bills", .08, "Electricity", 10], ["Subscriptions", .04, "", 11]].forEach(([c, s, n, x]) => t.push(tx(d(x), "Expense", c, Math.round(out * s / 10) * 10, n))) });
  t.push(tx("2027-05-12", "Expense", "Food & Dining", 450, "Chai"), tx("2027-05-11", "Expense", "Food & Dining", 450, "Chai"), tx("2027-05-09", "Income", "Received (owed)", 20000, "", { rid: "o1" }));
  return base(t, [{ id: "o1", who: "Bilal Traders", what: "Website", amt: 60000, exp: "2027-05-20", t: 1 }, { id: "o2", who: "Sana", what: "Shared trip", amt: 12000, exp: "", t: 2 }]);
}
