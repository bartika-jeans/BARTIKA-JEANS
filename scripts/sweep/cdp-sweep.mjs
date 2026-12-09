// Loads every page in a real Chrome, collects console errors, failed requests, layout overflow.
import fs from "node:fs";
const BASE = process.env.BASE || "http://127.0.0.1:3100";
const PAGES = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const OUT = process.argv[3] || "/tmp/sweep/out.json";
const WIDTH = Number(process.env.W || 390), HEIGHT = Number(process.env.H || 844);
const shots = (process.env.SHOTS || "").split(",").filter(Boolean);

const list = await (await fetch("http://127.0.0.1:9222/json/list")).json();
let page = list.find((t) => t.type === "page");
if (!page) page = await (await fetch("http://127.0.0.1:9222/json/new?about:blank", { method: "PUT" })).json();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map(); const events = [];
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  else if (msg.method) events.push(msg);
};
const T0=Date.now();const step=(m)=>console.log(`[${Date.now()-T0}ms] ${m}`);
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
step("connected");
await send("Page.enable"); await send("Runtime.enable"); await send("Log.enable"); await send("Network.enable");
step("enabled");
await send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: HEIGHT, deviceScaleFactor: 2, mobile: WIDTH < 500 });

const errors = [];
function collect(url) {
  const out = { console: [], failed: [], http4xx5xx: [], exceptions: [] };
  for (const e of events) {
    if (e.method === "Runtime.consoleAPICalled" && e.params.type === "error") out.console.push(e.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 200));
    if (e.method === "Runtime.exceptionThrown") out.exceptions.push((e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text || "").slice(0, 200));
    if (e.method === "Log.entryAdded" && e.params.entry.level === "error") out.console.push((e.params.entry.text || "").slice(0, 200));
    if (e.method === "Network.loadingFailed" && !e.params.canceled) out.failed.push((e.params.errorText || "") + " " + (e.params.type || ""));
    if (e.method === "Network.responseReceived" && e.params.response.status >= 400) out.http4xx5xx.push(e.params.response.status + " " + e.params.response.url.replace(BASE, ""));
  }
  events.length = 0;
  return out;
}
async function evaluate(expr) {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  return r.result?.result?.value;
}
step("metrics set");
// Sign in once, so the pages behind the auth gate render for real.
if (process.env.LOGIN_EMAIL) {
  await send("Page.navigate", { url: BASE + "/login" });
  await sleep(1500);
  await evaluate(`(() => {
    const set = (el, v) => { const s = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set; s.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
    const email = document.querySelector('input[name=email]');
    const password = document.querySelector('input[name=password]');
    if (email) set(email, ${JSON.stringify(process.env.LOGIN_EMAIL)});
    if (password) set(password, ${JSON.stringify(process.env.LOGIN_PASSWORD || "")});
    const btn = document.querySelector('button[type=submit]');
    if (btn) btn.click(); else { const form = document.querySelector('form'); if (form) form.requestSubmit(); }
    return true;
  })()`);
  await sleep(2500);
  const where = await evaluate("location.pathname + location.search");
  const cookieNames = await evaluate("document.cookie.split('; ').map(c => c.split('=')[0]).join(',')");
  console.log(JSON.stringify({ login_landed_on: where, cookies: cookieNames }));
  events.length = 0;
}
step("login done");
const results = [];
for (const path of PAGES) {
  events.length = 0;
  await send("Page.navigate", { url: BASE + path });
  await sleep(Number(process.env.WAIT || 1200));
  const info = await evaluate(`(() => {
    const imgs = [...document.images];
    const broken = imgs.filter(i => i.complete && i.naturalWidth === 0).map(i => i.currentSrc || i.src).slice(0,5);
    const de = document.documentElement;
    const wide = [...document.querySelectorAll('*')].filter(el => el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0).length;
    const text = (document.body.innerText || '');
    const latin = (text.match(/\\b[A-Za-z]{4,}\\b/g) || []).length;
    return { finalPath: location.pathname, title: document.title, dir: de.getAttribute('dir'), lang: de.getAttribute('lang'),
      overflowX: de.scrollWidth > de.clientWidth ? de.scrollWidth - de.clientWidth : 0, wideEls: wide,
      brokenImgs: broken, textLen: text.length, latinWords: latin,
      first: text.replace(/\\s+/g,' ').slice(0,120) };
  })()`).catch(() => null);
  const errs = collect(path);
  step("page " + path);
  if (shots.includes(path)) {
    const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    if (shot.result?.data) fs.writeFileSync(`/tmp/sweep/shot${path.replace(/\W+/g, "_") || "_root"}_${WIDTH}.png`, Buffer.from(shot.result.data, "base64"));
  }
  results.push({ path, ...info, ...errs });
  fs.writeFileSync(OUT, JSON.stringify(results, null, 1));
}
fs.writeFileSync(OUT, JSON.stringify(results, null, 1));
const bad = results.filter((r) => (r.console?.length || r.exceptions?.length || r.http4xx5xx?.length || r.brokenImgs?.length));
console.log(JSON.stringify({
  pages_loaded: results.length, width: WIDTH,
  pages_with_problems: bad.length,
  console_error_pages: results.filter((r) => r.console?.length).length,
  exception_pages: results.filter((r) => r.exceptions?.length).length,
  http_error_pages: results.filter((r) => r.http4xx5xx?.length).length,
  broken_image_pages: results.filter((r) => r.brokenImgs?.length).length,
  overflow_pages: results.filter((r) => (r.overflowX || 0) > 2).map((r) => `${r.path}+${r.overflowX}px`),
  latin_on_arabic_pages: results.filter((r) => (r.latinWords || 0) > 3).map((r) => `${r.path}:${r.latinWords}`),
  redirected_to_login: results.filter((r) => r.finalPath === "/login" && r.path !== "/login").map((r) => r.path),
  rendered: results.filter((r) => r.finalPath === r.path || (r.path === "/" && r.finalPath === "/dashboard")).length,
  sample_problems: bad.slice(0, 8).map((r) => ({ path: r.path, console: r.console?.slice(0,2), http: r.http4xx5xx?.slice(0,3), imgs: r.brokenImgs?.slice(0,2) })),
}, null, 1));
ws.close();
process.exit(0);
