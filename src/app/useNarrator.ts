"use client";
// Narración con la síntesis de voz del navegador (Web Speech API): no usa claves ni servicios externos.
// Lee el texto por frases (evita el corte de Chrome en textos largos y permite retomar a mitad) e informa
// de la palabra que se está leyendo (evento `boundary`). Si el navegador no da esos eventos, la posición
// se estima por tiempo.
import { useCallback, useEffect, useRef, useState } from "react";

export type NarratorVoice = "openai" | "mistral" | "deepseek";

/** Palabra que se está leyendo: posiciones en el texto plano del turno `key`. */
export interface SpokenWord {
  key: number;
  start: number;
  end: number;
}

export interface SpeakOptions {
  /** Identifica el texto (número de turno) para saber dónde resaltar. */
  key: number;
  text: string;
  /** Posición desde la que se lee (para retomar tras una pausa). */
  from: number;
  who: NarratorVoice;
  /** Frase previa que no se resalta (por ejemplo «OpenAI, Analítica.»). */
  intro?: string;
  onDone: () => void;
  /** La voz no arrancó: el llamador debe seguir sin voz. */
  onFail: () => void;
}

const RATE = 1.05;
const CHARS_PER_SECOND = 14 * RATE; // solo para la estimación sin eventos de palabra

function sentences(text: string, from: number) {
  const out: { start: number; text: string }[] = [];
  const re = /[^.!?…;:\n]+[.!?…;:\n]*/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const end = m.index + m[0].length;
    if (end <= from) continue;
    const start = Math.max(m.index, from);
    const chunk = text.slice(start, end);
    if (chunk.trim()) out.push({ start, text: chunk });
  }
  return out;
}

/** Palabra que empieza en `at` (o la siguiente, si `at` cae en un espacio). */
function wordAt(text: string, at: number) {
  let i = Math.max(0, Math.min(at, text.length - 1));
  while (i < text.length - 1 && /\s/.test(text[i])) i++;
  let start = i;
  while (start > 0 && /\S/.test(text[start - 1])) start--;
  let end = i;
  while (end < text.length && /\S/.test(text[end])) end++;
  return { start, end: Math.max(end, start + 1) };
}

interface BotVoice {
  voice: SpeechSynthesisVoice | null;
  pitch: number;
}

const BOTS: NarratorVoice[] = ["openai", "mistral", "deepseek"];

/** Voz preferida de cada bot (nombres de voces de Windows/Edge/macOS en castellano). */
const PREFERRED: Record<NarratorVoice, RegExp> = {
  openai: /pablo|jorge|[aá]lvaro|ra[uú]l|diego|enrique|carlos|juan/i, // voz masculina
  mistral: /helena|elvira|m[oó]nica|paulina|dalia|elena/i,
  deepseek: /laura|luc[ií]a|sabina|ximena|conchita|paloma/i,
};

/** Tono propio de cada bot: los distingue aunque dos compartan voz. */
const PITCH: Record<NarratorVoice, number> = { openai: 0.95, mistral: 1.1, deepseek: 0.85 };
const PITCH_SHARED: Record<NarratorVoice, number> = { openai: 0.75, mistral: 1.25, deepseek: 1 };

/**
 * Una voz distinta para cada bot. Primero las voces en castellano locales (dan eventos de palabra) y de es-ES;
 * cada bot toma su preferida si existe y, si no, la primera que quede libre. Si no hay voces para todos,
 * se repiten, pero con tonos muy distintos.
 */
function pickVoices(): Record<NarratorVoice, BotVoice> {
  const es = window.speechSynthesis.getVoices().filter((v) => /^es([-_]|$)/i.test(v.lang));
  const rank = (v: SpeechSynthesisVoice) => (v.localService ? 0 : 10) + (/^es[-_]ES$/i.test(v.lang) ? 0 : 1);
  es.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  const best = es.length ? rank(es[0]) : 0;
  const pool = es.filter((v) => rank(v) === best); // mismo tipo de voz para todos (no mezclar local y en red)
  const used = new Set<SpeechSynthesisVoice>();
  const chosen = {} as Record<NarratorVoice, SpeechSynthesisVoice | null>;
  for (const bot of BOTS) {
    const v = pool.find((x) => !used.has(x) && PREFERRED[bot].test(x.name)) ?? pool.find((x) => !used.has(x)) ?? null;
    if (v) used.add(v);
    chosen[bot] = v;
  }
  const result = {} as Record<NarratorVoice, BotVoice>;
  for (const bot of BOTS) {
    const voice = chosen[bot] ?? pool[0] ?? null;
    const shared = BOTS.some((other) => other !== bot && (chosen[other] ?? pool[0] ?? null) === voice);
    result[bot] = { voice, pitch: shared ? PITCH_SHARED[bot] : PITCH[bot] };
  }
  return result;
}

/** Nombre corto para mostrar: «Microsoft Pablo - Spanish (Spain)» → «Pablo». */
function shortName(v: SpeechSynthesisVoice | null) {
  if (!v) return null;
  return v.name.replace(/^(Microsoft|Google|Apple)\s+/i, "").split(/\s+-\s+|\s+\(/)[0].replace(/\s+(Desktop|Online.*)$/i, "");
}

export type VoiceNames = Record<NarratorVoice, string | null>;

export function useNarrator() {
  const [supported, setSupported] = useState(false);
  const [spoken, setSpoken] = useState<SpokenWord | null>(null);
  const [voiceNames, setVoiceNames] = useState<VoiceNames>({ openai: null, mistral: null, deepseek: null });
  const voices = useRef<Record<NarratorVoice, BotVoice>>({
    openai: { voice: null, pitch: 1 },
    mistral: { voice: null, pitch: 1 },
    deepseek: { voice: null, pitch: 1 },
  });
  const session = useRef(0); // invalida los eventos de lecturas canceladas
  const position = useRef(0);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    if (!("speechSynthesis" in window)) return;
    const synth = window.speechSynthesis;
    const load = () => {
      voices.current = pickVoices();
      setVoiceNames({
        openai: shortName(voices.current.openai.voice),
        mistral: shortName(voices.current.mistral.voice),
        deepseek: shortName(voices.current.deepseek.voice),
      });
      setSupported(synth.getVoices().length > 0);
    };
    const first = window.setTimeout(load, 0);
    synth.addEventListener("voiceschanged", load);
    return () => {
      window.clearTimeout(first);
      synth.removeEventListener("voiceschanged", load);
      // Contador (no un nodo del DOM): se incrementa a propósito para descartar eventos de la lectura cancelada.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      session.current++;
      synth.cancel();
    };
  }, []);

  const clearTimers = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };

  /** Detiene la lectura y devuelve la posición en la que iba (para retomar). */
  const stop = useCallback(() => {
    session.current++;
    clearTimers();
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    return position.current;
  }, []);

  const speak = useCallback(
    (opts: SpeakOptions) => {
      stop();
      const id = session.current;
      const alive = () => session.current === id;
      const synth = window.speechSynthesis;
      const { key, text, who } = opts;
      const { voice, pitch } = voices.current[who];

      const queue: { start: number; text: string }[] = sentences(text, opts.from);
      if (opts.intro && opts.from === 0) queue.unshift({ start: -1, text: opts.intro });
      position.current = opts.from;
      setSpoken(opts.from > 0 ? { key, ...wordAt(text, opts.from) } : null);

      let boundaryWorks = false;
      const mark = (at: number) => {
        position.current = at;
        setSpoken({ key, ...wordAt(text, at) });
      };

      const say = (i: number) => {
        if (!alive()) return;
        clearTimers();
        if (i >= queue.length) {
          position.current = 0; // turno terminado: si se vuelve a él, empieza desde el principio
          setSpoken(null);
          opts.onDone();
          return;
        }
        const chunk = queue[i];
        const u = new SpeechSynthesisUtterance(chunk.text);
        u.lang = voice?.lang ?? "es-ES";
        if (voice) u.voice = voice;
        u.rate = RATE;
        u.pitch = pitch;
        let started = false;
        let t0 = 0;
        u.onstart = () => {
          started = true;
          t0 = performance.now();
          if (alive() && chunk.start >= 0) mark(chunk.start);
        };
        u.onboundary = (e) => {
          if (!alive() || e.name !== "word" || chunk.start < 0) return;
          boundaryWorks = true;
          mark(chunk.start + e.charIndex);
        };
        u.onend = () => say(i + 1);
        u.onerror = (e) => {
          if (e.error !== "interrupted" && e.error !== "canceled") say(i + 1);
        };
        // Sin eventos de palabra: estimación por tiempo.
        const tick = window.setInterval(() => {
          if (!alive() || !started || boundaryWorks || chunk.start < 0) return;
          const elapsed = ((performance.now() - t0) / 1000) * CHARS_PER_SECOND;
          mark(chunk.start + Math.min(chunk.text.length - 1, Math.floor(elapsed)));
        }, 150);
        // Si la voz no arranca en 5 s, se avisa para seguir sin voz.
        const watchdog = window.setTimeout(() => {
          if (alive() && !started) {
            stop();
            setSpoken(null);
            opts.onFail();
          }
        }, 5000);
        timers.current.push(tick, watchdog);
        synth.resume();
        synth.speak(u);
      };

      // Chrome a veces ignora un speak() justo después de cancel(): pequeña espera.
      timers.current.push(window.setTimeout(() => say(0), 80));
    },
    [stop],
  );

  return { supported, spoken, voiceNames, speak, stop };
}
