// Uso: node pruebas/avatares-28.mjs <carpetaSalida> [url]   (por defecto http://localhost:3000/, con npm run dev en marcha)
// Prueba de los 28 estados en Chrome headless (CDP), sin llamar a ningún modelo:
//  - abre la «Prueba de los 28 estados» y recorre los 28 turnos con → (y vuelve atrás con ←);
//  - en cada turno comprueba qué avatar está activo, su etiqueta «Habla ahora» y que se ha llamado a
//    avatar.play(turno.expresion) en el avatar de ESE modelo (se intercepta BoopFace.prototype.play);
//  - la reproducción automática usa la misma lógica; pantalla estrecha (375 px) y movimiento reducido;
//  - el indicativo de Tab y el atajo Ctrl + Enter junto al botón.
// La voz del navegador se desactiva (sin audio). Guarda capturas e imprime OK/FALLA por comprobación.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const outDir = process.argv[2];
const url = process.argv[3] ?? "http://localhost:3000/";
fs.mkdirSync(outDir, { recursive: true });
const port = 9338;
const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", [
  "--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(outDir, "profile")}`,
  "--window-size=1280,900", "--no-first-run", "about:blank",
], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 40; i++) {
  try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page"); if (target) break; } catch {}
  await sleep(250);
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let id = 0; const pending = new Map();
ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => (await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;

const results = [];
const check = (name, ok, extra = "") => { results.push({ name, ok }); console.log(`${ok ? "OK  " : "FALLA"} ${name}${extra ? "  -> " + extra : ""}`); };

async function shot(name, full = false) {
  const { result } = await send("Page.getLayoutMetrics");
  const vp = result.cssVisualViewport;
  const size = full ? result.cssContentSize : { width: vp.clientWidth, height: vp.clientHeight };
  const r = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: full, clip: { x: 0, y: full ? 0 : vp.pageY, width: size.width, height: size.height, scale: 1 } });
  fs.writeFileSync(path.join(outDir, name), Buffer.from(r.result.data, "base64"));
  console.log("     captura", name);
}

const KEYS = { ArrowRight: 39, ArrowLeft: 37 };
async function key(k) {
  const base = { key: k, code: k, windowsVirtualKeyCode: KEYS[k], nativeVirtualKeyCode: KEYS[k] };
  await send("Input.dispatchKeyEvent", { type: "keyDown", ...base });
  await send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
}
const clickText = (text) => ev(`(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.includes(${JSON.stringify(text)})); if (!b) return false; b.click(); return true; })()`);

// Sin voz (no suena nada) y contador de peticiones a /api/debate (la prueba no debe hacer ninguna).
await send("Page.addScriptToEvaluateOnNewDocument", { source: `
  Object.defineProperty(window, "speechSynthesis", { value: undefined, configurable: true });
  window.__debateCalls = 0; const f = window.fetch;
  window.fetch = (u, o) => { if (String(u).includes("/api/debate")) { window.__debateCalls++; return Promise.reject(new Error("bloqueado en la prueba")); } return f(u, o); };
` });
await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url });
await sleep(3000);

// Registro de llamadas: avatar (por su asiento) y acción.
const installSpy = () => ev(`customElements.whenDefined("boop-face").then(() => {
  const P = customElements.get("boop-face").prototype;
  if (P.__spy) return true;
  P.__spy = true; window.__plays = [];
  const who = (el) => (el.closest("li")?.className.match(/seat_(openai|mistral|deepseek)/) || [])[1] || "otro";
  const play = P.play, reset = P.reset;
  P.play = function (a) { window.__plays.push({ who: who(this), a, t: performance.now() }); return play.call(this, a); };
  P.reset = function () { window.__plays.push({ who: who(this), a: "reset", t: performance.now() }); return reset.call(this); };
  return true;
})`);
check("BoopFace (build completa) se carga desde /vendor", (await installSpy()) === true);
check("Skins: cada avatar lleva la suya", (await ev(`[...document.querySelectorAll("boop-face")].map((b) => b.getAttribute("skin")).join(",")`)) === "1006,1005");

// ---- Indicativo de Tab y atajo junto al botón ----
check("Indicativo «Tab» visible bajo la pregunta", (await ev(`document.querySelector("#question-help button")?.textContent.trim()`)) === "Tab ↹");
check("Ctrl + Enter junto al botón de iniciar", (await ev(`(() => { const s = document.querySelector("#start-shortcut"); return !!s && s.nextElementSibling?.type === "submit"; })()`)) === true);
await ev(`document.querySelector("#question-help button").click()`);
await sleep(200);
check("Pulsar el indicativo escribe la sugerencia", (await ev(`document.querySelector("#question").value.startsWith("¿Debería")`)) === true);
check("Con texto, el indicativo desaparece", (await ev(`!document.querySelector("#question-help button")`)) === true);
await ev(`(() => { const t = document.querySelector("#question"); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set; set.call(t, ""); t.dispatchEvent(new Event("input", { bubbles: true })); })()`);
await sleep(200);
await shot("1-inicio-indicativo-tab.png");

// ---- Prueba de los 28 estados ----
check("Botón «Prueba de los 28 estados»", await clickText("Prueba de los 28 estados"));
await sleep(1500);
const counter = () => ev(`document.querySelector("[class*=counter]")?.textContent ?? ""`);
check("Contador «Turno 1 de 28»", (await counter()).startsWith("Turno 1 de 28"), await counter());
check("Tres avatares en el reparto", (await ev(`document.querySelectorAll("[class*=cast] boop-face").length`)) === 3);
check("Etiqueta «Moderadora» junto a DeepSeek", (await ev(`document.querySelector("[class*=seat_deepseek] [class*=moderatorBadge]")?.textContent`)) === "Moderadora");

const state = () => ev(`(() => {
  const act = document.querySelector("[class*=seatActive]");
  const tag = document.querySelector("[class*=expressionTag]")?.textContent ?? "";
  return { active: (act?.className.match(/seat_(openai|mistral|deepseek)/) || [])[1], status: act?.querySelector("[class*=seatStatus]")?.textContent ?? "",
           speaker: document.querySelector("article [class*=speaker]")?.textContent ?? "", expr: (tag.match(/\\(([a-z-]+)\\)/) || [])[1] };
})()`);
const lastFor = (who, since) => ev(`window.__plays.filter((p) => p.who === "${who}" && p.t >= ${since}).map((p) => p.a)`);

const ORDER = ["openai", "mistral", "deepseek"];
const seen = new Set();
let syncOk = 0;
const failures = [];
await ev(`document.querySelector("[class*=navBar] button").focus()`);
for (let i = 0; i < 28; i++) {
  // El turno 1 se muestra al cargar la prueba: se cuentan sus llamadas desde el principio.
  const since = i === 0 ? 0 : await ev("performance.now()");
  if (i > 0) await key("ArrowRight");
  await sleep(i === 27 ? 1300 : 450); // wake: duerme y despierta a los 0,9 s
  const s = await state();
  const calls = await lastFor(s.active, since);
  const expectWho = ORDER[i % 3];
  const ok = s.active === expectWho && s.status.includes("Habla ahora") &&
    (s.expr === "idle" ? calls.includes("reset") : s.expr === "wake" ? calls.includes("sleep") && calls.includes("wake") : calls.includes(s.expr));
  if (ok) syncOk++; else failures.push(`${i + 1}: ${JSON.stringify(s)} llamadas=${calls.join("|")}`);
  seen.add(s.expr);
  if (["love", "wary", "smug-bounce"].includes(s.expr)) await shot(`2-turno-${i + 1}-${s.active}-${s.expr}.png`);
}
check("28 turnos: avatar correcto + «Habla ahora» + play(expresion)", syncOk === 28, failures.join(" ; "));
check("Se han visto las 28 expresiones distintas", seen.size === 28, `${seen.size}`);
check("Contador al final «Turno 28 de 28»", (await counter()).startsWith("Turno 28 de 28"), await counter());

// Volver atrás repite la expresión del turno anterior en su avatar.
let since = await ev("performance.now()");
await key("ArrowLeft");
await sleep(450);
let s = await state();
check("← vuelve al turno 27 y reproduce su expresión", s.expr === "sleep" && s.active === "deepseek" && (await lastFor("deepseek", since)).includes("sleep"), JSON.stringify(s));
// Saltar con la línea de tiempo.
since = await ev("performance.now()");
await ev(`document.querySelectorAll("[class*=timeline] button")[9].click()`);
await sleep(450);
s = await state();
check("Clic en el turno 10 → OpenAI hace wary", s.expr === "wary" && s.active === "openai" && (await lastFor("openai", since)).includes("wary"), JSON.stringify(s));

// Filtro DeepSeek: solo la moderadora (9 turnos).
await clickText("DeepSeek");
await sleep(400);
check("Filtro DeepSeek: 9 turnos de la moderadora", (await counter()).includes("de 9"), await counter());
await clickText("Todos");
await sleep(300);

// Reproducción automática (sin voz, al ritmo de lectura): misma lógica que un debate real.
since = await ev("performance.now()");
await clickText("Reproducir");
await sleep(9500);
s = await state();
const plays = await ev(`window.__plays.filter((p) => p.t >= ${since} && p.a !== "reset").map((p) => p.who + ":" + p.a)`);
check("Reproducir avanza solo y cada turno hace play()", (await counter()).startsWith("Turno 3") && plays.includes("mistral:bored") && plays.includes("deepseek:waiting-spin"), `${await counter()} · ${plays.join(", ")}`);
await clickText("Pausar");

check("La prueba no ha llamado a /api/debate", (await ev("window.__debateCalls")) === 0);

// ---- Pantalla estrecha (375 px) ----
await send("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
await sleep(800);
check("375 px: sin desbordamiento horizontal", (await ev("document.documentElement.scrollWidth")) <= 375, String(await ev("document.documentElement.scrollWidth")));
check("375 px: avatares más pequeños (56 px)", (await ev(`document.querySelector("[class*=seat_openai] boop-face").getAttribute("size")`)) === "56");
await ev(`document.querySelector("[class*=cast]").scrollIntoView()`);
await sleep(300);
await shot("3-movil-375.png");

// ---- Movimiento reducido ----
await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
await sleep(600);
check("Movimiento reducido: motion=\"reduce\" en los avatares", (await ev(`[...document.querySelectorAll("boop-face")].every((b) => b.getAttribute("motion") === "reduce")`)) === true);
check("Movimiento reducido: el fondo queda quieto", (await ev(`getComputedStyle(document.body, "::before").animationName`)) === "none");
await key("ArrowRight");
await sleep(300);
s = await state();
check("Movimiento reducido: el texto sigue diciendo quién habla", s.status.includes("Habla ahora") && s.speaker.length > 0, JSON.stringify(s));
await ev(`document.querySelector("[class*=cast]").scrollIntoView()`);
await sleep(300);
await shot("4-movimiento-reducido.png");

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} comprobaciones correctas`);
ws.close();
chrome.kill();
process.exit(failed ? 1 : 0);
