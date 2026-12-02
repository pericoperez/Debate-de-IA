// Uso: node pruebas/voz-simulada.mjs <carpetaSalida>  (con npm run dev en marcha y Chrome instalado)
// Prueba la lectura en voz alta SIN sonido y SIN llamar a los modelos: simula /api/debate con un debate guardado
// y sustituye la voz del navegador por una simulada que anota qué voz/tono se pide y emite los eventos de palabra.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const outDir = process.argv[2];
fs.mkdirSync(outDir, { recursive: true });
const port = 9337;
const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", [
  "--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(outDir, "profile")}`,
  "--window-size=1280,900", "--no-first-run", "--mute-audio", "--autoplay-policy=no-user-gesture-required", "about:blank",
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

// Simula /api/debate (NDJSON) con un debate guardado: no llama a ningún modelo. Es un debate real de 1 ronda con el
// formato de los avatares (modelo, personalidad, texto, expresion) y la expresión de la moderadora.
const saved = JSON.parse(fs.readFileSync(new URL("./resultados-avatares/debate-real-1-ronda.json", import.meta.url), "utf8"));
await send("Page.addScriptToEvaluateOnNewDocument", { source: `
  window.__saved = ${JSON.stringify(saved)};
  window.__utts = [];
  (() => {
    const synth = window.speechSynthesis; let timers = [];
    synth.speak = (u) => {
      window.__utts.push({ voice: u.voice ? u.voice.name : null, pitch: u.pitch, text: u.text });
      const words = [...u.text.matchAll(/\S+/g)]; let t = 30;
      timers.push(setTimeout(() => u.onstart && u.onstart({}), t));
      for (const w of words) { t += 45; timers.push(setTimeout(() => u.onboundary && u.onboundary({ name: "word", charIndex: w.index, charLength: w[0].length }), t)); }
      timers.push(setTimeout(() => u.onend && u.onend({}), t + 45));
    };
    synth.cancel = () => { timers.forEach(clearTimeout); timers = []; };
    synth.resume = () => {};
  })();
  const realFetch = window.fetch;
  window.fetch = (u, o) => {
    if (!String(u).includes("/api/debate")) return realFetch(u, o);
    const r = window.__saved, enc = new TextEncoder();
    const events = [{ type: "start", requestId: r.requestId, question: r.question, participants: r.participants, totalTurns: r.turns.length },
      ...r.turns.map((t) => ({ type: "turn", turn: t })), { type: "moderating" }, { type: "result", result: r }];
    const body = new ReadableStream({ async start(c) { for (const e of events) { await new Promise((ok) => setTimeout(ok, 250)); c.enqueue(enc.encode(JSON.stringify(e) + String.fromCharCode(10))); } c.close(); } });
    return Promise.resolve(new Response(body, { status: 200, headers: { "Content-Type": "application/x-ndjson" } }));
  };` });
await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: "http://localhost:3000/" });
await sleep(3500);
const voices = await ev(`new Promise((ok) => { const v = speechSynthesis.getVoices(); if (v.length) return ok(v); speechSynthesis.onvoiceschanged = () => ok(speechSynthesis.getVoices()); setTimeout(() => ok(speechSynthesis.getVoices()), 3000); }).then((v) => v.filter((x) => x.lang.startsWith("es")).map((x) => x.name + (x.localService ? " (local)" : "")))`);
console.log("Voces en castellano:", voices);
if (!(await ev("!!window.__saved"))) { console.log("ABORTADO: la simulación no está activa (no se envía nada)"); chrome.kill(); process.exit(1); }

await tabTo((a) => a === "question");
await key("Tab");
await tabTo((a) => a === "Iniciar debate");
await key("Enter");
for (let i = 0; i < 60 && !(await ev(`!!document.querySelector("#synthesis-title")`)); i++) await sleep(250);
check("Debate simulado cargado", await ev(`!!document.querySelector("#synthesis-title")`));
check("Botón «Leer en voz alta» visible y activo", (await ev(`[...document.querySelectorAll("button")].find((b) => b.textContent === "Leer en voz alta")?.getAttribute("aria-pressed")`)) === "true");

const roles = await ev(`[...document.querySelectorAll("[class*=fighterRole]")].map((x) => x.textContent)`);
const meta = await ev(`document.querySelector("#synthesis-title").nextElementSibling.textContent`);
console.log("     tarjetas:", roles.join(" | "), "\n     síntesis:", meta);
const names = [...roles.map((r) => r.split("voz ")[1]), meta.split("voz ")[1]];
check("Cada bot tiene una voz distinta (OpenAI, Mistral, DeepSeek)", names.every(Boolean) && new Set(names).size === 3, names.join(", "));

// Reproducir desde el turno 1 hasta el final
await tabTo((a) => a.startsWith("Ir al turno 1"));
await key("Enter");
await tabTo((a) => a.includes("Reproducir"), true);
await key("Enter");
const seq = []; let sawMark = false;
for (let i = 0; i < 200; i++) {
  await sleep(250);
  const st = await ev(`[document.querySelector("[class*=counter]").textContent, document.querySelector("[class*=playButton]").getAttribute("aria-pressed"), !!document.querySelector("[class*=bubble] mark")]`);
  sawMark ||= st[2];
  if (seq.at(-1) !== st[0]) seq.push(st[0]);
  if (i === 6) await shot("voz3-turno.png");
  if (st[1] === "false") break;
}
console.log("     secuencia:", seq.join(" -> "));
check("Lee los 2 turnos y la conclusión de la moderadora seguidos y se detiene al final", seq.join("|") === "Turno 1 de 3|Turno 2 de 3|Turno 3 de 3");
check("Resalta palabras en las intervenciones", sawMark);
const utts = await ev("window.__utts");
const intros = utts.filter((u) => /^(OpenAI|Mistral|DeepSeek), /.test(u.text)).map((u) => `${u.text.split(",")[0]}=${u.voice} (tono ${u.pitch})`);
console.log("     presentaciones:", intros.join(" | "));
const byBot = (b) => new Set(utts.filter((u) => u.text.startsWith(b + ",")).map((u) => u.voice + u.pitch));
check("OpenAI y Mistral hablan con voces distintas y siempre la misma", byBot("OpenAI").size === 1 && byBot("Mistral").size === 1 && [...byBot("OpenAI")][0] !== [...byBot("Mistral")][0]);
check("La conclusión (último paso) se lee con la voz de DeepSeek", byBot("DeepSeek").size === 1 && ![...byBot("DeepSeek")].some((v) => byBot("OpenAI").has(v) || byBot("Mistral").has(v)));

// Escuchar la síntesis
await ev(`window.__utts.length = 0`);
await tabTo((a) => a.includes("Escuchar la síntesis"));
await key("Enter");
let synthMark = false;
for (let i = 0; i < 12; i++) { await sleep(250); synthMark ||= await ev(`!!document.querySelector("section[aria-labelledby=synthesis-title] mark")`); if (i === 8) await shot("voz3-sintesis.png"); }
const sv = await ev(`window.__utts[0]`);
check("La síntesis se lee con la voz de DeepSeek y se resalta", synthMark && names[2] && sv.voice.includes(names[2]), `${sv.voice} (tono ${sv.pitch}): «${sv.text}»`);
for (let i = 0; i < 120 && (await ev(`document.querySelector("[class*=listenButton]").getAttribute("aria-pressed")`)) === "true"; i++) await sleep(250);
check("Al terminar la síntesis el botón vuelve a «Escuchar»", (await ev(`document.querySelector("[class*=listenButton]").textContent`)).includes("Escuchar"));
console.log(`\nResumen: ${results.filter((r) => r.ok).length}/${results.length}. Sin sonido y sin llamadas a modelos.`);
ws.close(); chrome.kill(); process.exit(0);
