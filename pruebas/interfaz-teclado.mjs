// Uso: node pruebas/interfaz-teclado.mjs <carpetaSalida>  (con npm run dev en marcha y Chrome instalado)
// Prueba de la interfaz en Chrome headless (CDP) usando solo eventos de teclado: pregunta vacía, debate completo,
// navegación, filtro, reproducir/pausar y pantalla estrecha (375 px). Guarda capturas e imprime OK/FALLA por comprobación.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const outDir = process.argv[2];
fs.mkdirSync(outDir, { recursive: true });
const port = 9335;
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

async function shot(name, full = true) {
  const { result } = await send("Page.getLayoutMetrics");
  const { width, height } = full ? result.cssContentSize : result.cssLayoutViewport ?? result.layoutViewport;
  const r = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: full, clip: { x: 0, y: full ? 0 : result.cssVisualViewport.pageY, width: width ?? result.cssVisualViewport.clientWidth, height: height ?? result.cssVisualViewport.clientHeight, scale: 1 } });
  fs.writeFileSync(path.join(outDir, name), Buffer.from(r.result.data, "base64"));
  console.log("     captura", name);
}

const KEYS = { Tab: 9, Enter: 13, ArrowDown: 40, ArrowRight: 39, ArrowLeft: 37 };
async function key(k, modifiers = 0) {
  const base = { key: k, code: k, windowsVirtualKeyCode: KEYS[k], nativeVirtualKeyCode: KEYS[k], modifiers };
  await send("Input.dispatchKeyEvent", { type: "keyDown", ...base, ...(k === "Enter" ? { text: "\r" } : {}) });
  await send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
  await sleep(80);
}
const active = () => ev(`(() => { const a = document.activeElement; return a ? (a.id || a.getAttribute("aria-label") || a.textContent.trim()).slice(0, 60) : ""; })()`);
async function tabTo(pred, back = false, max = 40) {
  for (let i = 0; i < max; i++) {
    await key("Tab", back ? 8 : 0);
    const a = await active();
    if (pred(a)) return a;
  }
  throw new Error("No se llegó con Tab al elemento buscado");
}
const counter = () => ev(`document.querySelector("[class*=counter]")?.textContent ?? ""`);

// Cuenta las peticiones a /api/debate.
await send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__debateCalls = 0; const f = window.fetch; window.fetch = (u, o) => { if (String(u).includes("/api/debate")) window.__debateCalls++; return f(u, o); };` });
await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: "http://localhost:3000/" });
await sleep(3500);
await shot("1-inicio.png");

// ---- 1. Pregunta vacía / solo espacios: no se envía ----
await tabTo((a) => a === "question");
await send("Input.insertText", { text: "    " });
await key("Enter", 2); // Ctrl+Enter
await tabTo((a) => a === "Iniciar debate");
await key("Enter");
await sleep(400);
const calls0 = await ev("window.__debateCalls");
const msg = await ev(`document.querySelector("#question-help").textContent`);
check("Pregunta con solo espacios no genera petición", calls0 === 0, `peticiones=${calls0}; mensaje="${msg}"`);
check("Se marca el campo como inválido", (await ev(`document.querySelector("#question").getAttribute("aria-invalid")`)) === "true");
await shot("2-pregunta-vacia.png");

// ---- 2. Debate completo solo con teclado ----
await send("Page.reload");
await sleep(3500);
await tabTo((a) => a === "question");
await key("Tab"); // campo vacío: Tab escribe la pregunta sugerida y el foco se queda
const filled = await ev(`[document.querySelector("#question").value, document.activeElement.id]`);
check("Tab en el campo vacío escribe la sugerencia", filled[0].startsWith("¿Debería prohibirse") && filled[1] === "question", filled.join(" | "));
await key("Tab"); // con texto, Tab pasa al siguiente control (no atrapa el foco)
check("Con texto, Tab pasa al selector de OpenAI", (await active()) === "profile-openai", await active());
await key("ArrowDown"); // analitica -> esceptica
await sleep(300);
await shot("3-foco-selector.png", false);
await tabTo((a) => a === "profile-mistral");
await key("ArrowDown"); await key("ArrowDown"); await sleep(200); // esceptica -> pragmatica -> creativa
const sel = await ev(`[document.querySelector("#profile-openai").value, document.querySelector("#profile-mistral").value, document.querySelector("#profile-mistral-desc").textContent]`);
check("Selectores cambiados con teclado y descripción visible", sel[0] !== "analitica" && sel[1] !== "esceptica", sel.join(" | "));
await tabTo((a) => a === "Iniciar debate");
await key("Enter");
await sleep(1200);
const disabled = await ev(`document.querySelector("button[type=submit]").disabled`);
check("Botón de envío desactivado mientras se genera", disabled === true, await ev(`document.querySelector("button[type=submit]").textContent`));
await shot("4-cargando.png");

// Espera la primera intervención (antes de la síntesis)
let sawTurnBeforeSynthesis = false;
for (let i = 0; i < 120; i++) {
  const s = await ev(`[!!document.querySelector("[class*=bubble]"), !!document.querySelector("#synthesis-title")]`);
  if (s[0] && !s[1]) { sawTurnBeforeSynthesis = true; break; }
  if (s[1]) break;
  await sleep(500);
}
check("Las intervenciones aparecen antes de la síntesis", sawTurnBeforeSynthesis, await counter());
await shot("5-primer-turno.png");

for (let i = 0; i < 240; i++) {
  if (await ev(`!!document.querySelector("#synthesis-title") || !!document.querySelector("#error-title")`)) break;
  await sleep(1000);
}
const err = await ev(`document.querySelector("#error-title")?.textContent`);
check("Debate terminado con síntesis", !err, err ?? (await counter()));
await shot("6-resultado.png");

if (!err) {
  // Navegación con teclado: Tab hasta "← Anterior" (desactivado en el turno 1) -> se salta; vamos a Siguiente.
  // Al terminar, la vista sigue en el último turno si el usuario no se movió; volvemos al 1 con el punto 1.
  await tabTo((a) => a.startsWith("Ir al turno 1"));
  await key("Enter");
  check("Ir al turno 1 desde la línea de tiempo", (await counter()).startsWith("Turno 1 de"), await counter());
  await key("ArrowRight");
  check("Flecha → avanza", (await counter()).startsWith("Turno 2 de"), await counter());
  await key("ArrowLeft");
  check("Flecha ← retrocede", (await counter()).startsWith("Turno 1 de"), await counter());
  const prevDisabled = await ev(`[...document.querySelectorAll("button")].find(b => b.textContent.includes("Anterior")).getAttribute("aria-disabled")`);
  check("Anterior desactivado en el primer turno", prevDisabled === "true");
  await send("Runtime.evaluate", { expression: "window.scrollTo(0,0)" });
  // Filtro Mistral con teclado (Shift+Tab hacia atrás no hace falta: recorremos con Tab desde el principio)
  await tabTo((a) => a === "Mistral", true);
  await key("Enter");
  const filtered = await ev(`[document.querySelector("[class*=counter]").textContent, document.querySelector("[class*=speaker]").textContent, document.querySelector("[class*=badge]").textContent]`);
  check("Filtro Mistral: contador y solo turnos de Mistral", filtered[0].includes("solo Mistral") && filtered[1] === "Mistral", filtered.join(" | "));
  await tabTo((a) => a.startsWith("Siguiente"));
  await key("Enter");
  check("Siguiente con Enter (filtrado)", (await counter()).startsWith("Turno 2 de"), await counter());
  check("Al llegar al último turno el foco sigue en Siguiente", (await active()).startsWith("Siguiente"), await active());
  await shot("7-navegacion-foco.png");
  await tabTo((a) => a === "Todos", true);
  await key("Enter");
  check("Filtro Todos reinicia el turno", (await counter()).startsWith("Turno 1 de"), await counter());
  // Reproducir / Pausar
  await tabTo((a) => a.includes("Reproducir"));
  await key("Enter");
  const p1 = await ev(`document.querySelector("[class*=playButton]").getAttribute("aria-pressed")`);
  await key("Enter");
  const p2 = await ev(`document.querySelector("[class*=playButton]").getAttribute("aria-pressed")`);
  check("Reproducir y Pausar con teclado", p1 === "true" && p2 === "false", `${p1} -> ${p2}`);

  // Pantalla estrecha
  await send("Emulation.setDeviceMetricsOverride", { width: 375, height: 800, deviceScaleFactor: 1, mobile: true });
  await sleep(800);
  const overflow = await ev(`document.documentElement.scrollWidth`);
  check("Pantalla estrecha (375 px) sin desbordamiento horizontal", overflow <= 375, `scrollWidth=${overflow}`);
  await shot("8-estrecha.png");
}

console.log(`\nResumen: ${results.filter((r) => r.ok).length}/${results.length} comprobaciones correctas. Peticiones a /api/debate: ${await ev("window.__debateCalls")}`);
ws.close(); chrome.kill();
process.exit(0);
