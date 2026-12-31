// The tab bar sits at the true bottom, also when an installed iPhone app reports a viewport that is too short. Nothing is wider than small phones.
import { webkit, devices } from "playwright"; import { serve, sample } from "./lib.mjs";
let fails = 0, n = 0; const ok = (c, m) => { n++; if (!c) fails++; console.log(`  ${c ? "✓" : "✗"} ${m}`) }, near = (a, b) => Math.abs(a - b) <= 1;
const W = 393, H = 852, srv = await serve(), b = await webkit.launch();
async function open({ gap = 0, ios = true, w = W, h = H, theme = "light", data = sample() } = {}) {
  const c = await b.newContext({ ...devices["iPhone 15"], viewport: { width: w, height: h - gap }, screen: { width: w, height: h }, serviceWorkers: "block" }), p = await c.newPage(); p.errs = []; p.on("pageerror", e => p.errs.push(e.message)); await c.clock.setFixedTime(new Date(2027, 4, 14, 12));
  await p.addInitScript(([s, t, ios]) => { if (ios) Object.defineProperty(navigator, "standalone", { value: true }); localStorage.setItem("moneylog.v1", JSON.stringify(s)); localStorage.setItem("moneylog.ui", JSON.stringify({ theme: t })) }, [data, theme, ios]); await p.goto(srv.url + "?sim=1"); await p.waitForSelector(".tabbar button"); await p.waitForTimeout(250); return p;
}
const bar = p => p.evaluate(() => { const r = document.querySelector(".tabbar").getBoundingClientRect(), v = document.querySelector(".view.on .scroll").getBoundingClientRect(); return { top: r.top, bottom: r.bottom, view: v.bottom, pos: getComputedStyle(document.querySelector(".tabbar")).position } });
for (const [theme, gap] of [["light", 0], ["dark", 0], ["light", 59]]) {
  const p = await open({ theme, gap });
  for (const t of ["home", "history", "insights"]) { await p.locator(`[data-t=${t}]`).evaluate(e => e.click()); const x = await bar(p); ok(near(x.bottom, H) && x.pos !== "fixed" && x.view <= x.top + 1, `${theme}${gap ? ", viewport short" : ""}: ${t}: tab bar flush, nothing behind it (${x.bottom})`) }
  await p.locator("#add").evaluate(e => e.click()); await p.waitForTimeout(400); const s = await p.evaluate(() => ({ p: document.querySelector(".page").getBoundingClientRect().bottom, b: document.querySelector("#esave").getBoundingClientRect().bottom })); ok(near(s.p, H) && s.b <= H - 34, `${theme}${gap ? ", viewport short" : ""}: add: reaches the bottom, Save clears the home bar`); ok(!p.errs.length, "no errors " + p.errs); await p.context().close();
}
{ const p = await open({ gap: 59, ios: false }); ok(near((await bar(p)).bottom, H - 59), "browser tab: bar ends at the visible bottom"); await p.context().close() }
const big = sample(); big.open.amt = 12345678; big.tx[0].note = "A very long client name that goes on and on and on";
for (const [w, h] of [[320, 568], [360, 740], [375, 667]]) { // exact amounts are never cut off, and Add fits without scrolling
  const p = await open({ w, h, data: big, ios: false }), over = [];
  const wide = name => p.evaluate(([name, w]) => { const bad = []; document.querySelectorAll(".view.on *, .view.over *, .page.on *").forEach(e => { if (e.closest(".cats,.slot,svg,.sr")) return; const r = e.getBoundingClientRect(); if (r.width && r.right > w + 1) bad.push(name + ":" + (e.className || e.tagName)) }); document.querySelectorAll(".amt,.badge,.val,.chg,.hero").forEach(e => { if (e.scrollWidth > e.clientWidth + 1) bad.push(name + ": cut " + e.className) }); return bad }, [name, w]).then(x => over.push(...x));
  await wide("home"); for (const t of ["history", "insights"]) { await p.locator(`[data-t=${t}]`).click(); await wide(t) } await p.locator(".view.on #owed").click(); await p.waitForTimeout(350); await wide("owed"); await p.locator("[data-t=home]").click(); await p.locator("#gear").click(); await p.waitForTimeout(350); await wide("settings");
  await p.locator("#add").click(); for (let i = 0; i < 9; i++) await p.locator("[data-k='9']").click(); await wide("add"); ok(!over.length, `${w} px wide: nothing cut off ${[...new Set(over)].slice(0, 4)}`);
const fit = await p.evaluate(() => { const g = document.querySelector(".page"), s = document.querySelector("#esave").getBoundingClientRect(); return { over: g.scrollHeight - g.clientHeight, save: s.bottom <= innerHeight - 34 } }); ok(fit.save && (h < 600 || fit.over <= 1), `${w}×${h}: Add fits${h < 600 ? ", Save in view" : " without scrolling"} (${fit.over})`);
  const small = await p.evaluate(() => [...document.querySelectorAll(".page.on button, .tabbar button")].filter(e => { const r = e.getBoundingClientRect(); return r.width < 43.5 || r.height < 43.5 }).map(e => e.id || e.textContent)); ok(!small.length, `${w} px: every target is at least 44 pt ${small}`); await p.context().close();
}
for (const theme of ["light", "dark"]) { // text contrast, WCAG AA
  const p = await open({ theme }), low = await p.evaluate(() => { const v = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), L = h => { if (h.length === 4) h = "#" + [...h.slice(1)].map(c => c + c).join(""); const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(c => c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b }, C = (a, b) => { const [x, y] = [L(v(a)), L(v(b))].sort((m, n) => n - m); return (x + .05) / (y + .05) };
    return [["--tx", "--bg"], ["--mu", "--bg"], ["--mu", "--s1"], ["--mu", "--s2"], ["--good", "--bg"], ["--good", "--s1"], ["--bad", "--bg"], ["--bad", "--s1"], ["--pritx", "--pri"], ["--onmu", "--sf2"]].filter(x => C(...x) < 4.5).map(x => x.join("/") + " " + C(...x).toFixed(2)) }); ok(!low.length, `${theme}: all text at least 4.5:1 ${low}`); await p.context().close();
}
await b.close(); srv.close(); console.log(`shell: ${n - fails} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
