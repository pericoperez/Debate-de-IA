"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Debater, DebateStreamEvent, ErrorResponse, Moderation, ModerationMode, Participant, Turn } from "@/lib/debate-types";
import { EXPRESSION_LABEL, type Expression } from "@/lib/expressions";
import { PERSONALITIES, PERSONALITY_IDS, type PersonalityId } from "@/lib/personalities";
import { checkBrowserOllama, moderateInBrowser, OllamaBrowserError, streamReply, type StreamProvider } from "@/lib/streamReply";
import { DEMO_QUESTION, DEMO_TURNS } from "./demoDebate";
import RobotAvatar, { type RobotWho } from "./RobotAvatar";
import { useNarrow, useReducedMotion } from "./useMedia";
import { useNarrator } from "./useNarrator";
import styles from "./page.module.css";

const LABEL: Record<Participant, string> = { openai: "OpenAI", mistral: "Mistral", deepseek: "DeepSeek" };

/**
 * Un paso de la navegación: un turno del debate o, al final, la conclusión de la moderadora
 * (DeepSeek), que se recorre y se reproduce igual que los turnos y hace `play()` de su expresión.
 */
type Step = Turn & { conclusion?: boolean };

function conclusionStep(m: Moderation, turnNo: number): Step {
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  return {
    turn: turnNo,
    modelo: "deepseek",
    personalidad: "moderadora",
    texto:
      `Conclusión: ${n(m.agreements.length, "acuerdo", "acuerdos")} y ${n(m.disagreements.length, "desacuerdo", "desacuerdos")}. ` +
      (m.openQuestion ? `Queda abierta una cuestión: ${m.openQuestion}` : ""),
    expresion: m.expresion,
    ...(m.expresionRecibida !== undefined ? { expresionRecibida: m.expresionRecibida } : {}),
    model: m.model,
    profileName: "Moderadora",
    durationMs: m.durationMs,
    conclusion: true,
  };
}

/** Pregunta sugerida: se ve como placeholder y se escribe con Tab si el campo está vacío. */
const SUGGESTION = "¿Debería prohibirse el uso de IA en las pruebas prácticas de programación?";

/** Trozo de texto con el énfasis Markdown que a veces usan los modelos (*cursiva*, **negrita**). */
interface RichSegment {
  text: string;
  kind: "plain" | "em" | "strong";
  /** Posición en el texto plano (sin asteriscos), que es el que se lee en voz alta. */
  start: number;
}

function parseRich(text: string): { plain: string; segments: RichSegment[] } {
  const segments: RichSegment[] = [];
  let plain = "";
  for (const part of text.split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g)) {
    if (!part) continue;
    let kind: RichSegment["kind"] = "plain";
    let t = part;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) [kind, t] = ["strong", part.slice(2, -2)];
    else if (part.startsWith("*") && part.endsWith("*") && part.length > 2) [kind, t] = ["em", part.slice(1, -1)];
    segments.push({ text: t, kind, start: plain.length });
    plain += t;
  }
  return { plain, segments };
}

/** Pinta el texto (sin interpretar HTML). Con `word`: lo ya leído subrayado y la palabra actual resaltada. */
function renderRich(segments: RichSegment[], word: { start: number; end: number } | null) {
  return segments.map((s, i) => {
    let content: React.ReactNode = s.text;
    if (word) {
      const cut = (n: number) => Math.max(0, Math.min(s.text.length, n - s.start));
      const [a, b] = [cut(word.start), cut(word.end)];
      content = (
        <>
          {a > 0 && <span className={styles.read}>{s.text.slice(0, a)}</span>}
          {b > a && <mark className={styles.word}>{s.text.slice(a, b)}</mark>}
          {s.text.slice(b)}
        </>
      );
    }
    if (s.kind === "strong") return <strong key={i}>{content}</strong>;
    if (s.kind === "em") return <em key={i}>{content}</em>;
    return <Fragment key={i}>{content}</Fragment>;
  });
}
/** Lectura de la síntesis: un único texto con la posición de cada punto, para resaltar lo que se lee. */
const SYNTHESIS_KEY = -1;
interface ScriptPart {
  text: string;
  start: number;
}
function synthesisScript(m: Moderation) {
  let plain = "";
  const add = (text: string): ScriptPart => {
    const part = { text, start: plain.length };
    plain += text + (/[.!?…]$/.test(text.trim()) ? " " : ". ");
    return part;
  };
  add("Acuerdos");
  const agree = m.agreements.map((t) => add(t));
  add("Desacuerdos");
  const disagree = m.disagreements.map((t) => add(t));
  add("Cuestión abierta");
  const open = add(m.openQuestion);
  return { plain, items: { agree, disagree, open } };
}

const PART_LABEL: Record<string, string> = {
  validacion: "la validación de la petición",
  servidor: "el servidor de la app",
  openai: "OpenAI",
  mistral: "Mistral",
  ollama: "Ollama (DeepSeek, la moderadora)",
};

type Status = "idle" | "loading" | "moderating" | "done" | "error";
type Filter = "todos" | Participant;

const FILTERS: { id: Filter; label: string }[] = [
  { id: "todos", label: "Todos" },
  { id: "openai", label: "OpenAI" },
  { id: "mistral", label: "Mistral" },
  { id: "deepseek", label: "DeepSeek" },
];

/** Tiempo de lectura de un turno en reproducción automática (según su longitud). */
const readingTime = (text: string) => Math.min(12_000, Math.max(4_000, text.length * 22));

const visibleTurns = <T extends Turn>(turns: T[], filter: Filter) =>
  filter === "todos" ? turns : turns.filter((t) => t.modelo === filter);

/** Expresión que se muestra, con el aviso si el modelo envió una no válida. */
function expressionNote(t: Turn): string {
  const label = `${EXPRESSION_LABEL[t.expresion]} (${t.expresion})`;
  if (t.expresionRecibida === undefined) return label;
  return t.expresionRecibida === null
    ? `${label}: el modelo no indicó ninguna`
    : `${label}: «${t.expresionRecibida}» no está en el catálogo`;
}

export default function DebateApp() {
  // --- Configuración ---
  const [question, setQuestion] = useState("");
  const [profiles, setProfiles] = useState<Record<Debater, PersonalityId>>({ openai: "analitica", mistral: "esceptica" });
  const [rounds, setRounds] = useState(2);
  const [triedEmpty, setTriedEmpty] = useState(false);
  const questionRef = useRef<HTMLTextAreaElement>(null);

  // --- Debate recibido ---
  const [status, setStatus] = useState<Status>("idle");
  const [plannedTurns, setPlannedTurns] = useState(0);
  const [debateQuestion, setDebateQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [moderation, setModeration] = useState<Moderation | null>(null);
  const [failure, setFailure] = useState<ErrorResponse | null>(null);
  /** Dónde se genera la síntesis: Ollama del servidor (túnel a este equipo) o del ordenador de quien usa la web. */
  const [moderationVia, setModerationVia] = useState<ModerationMode | null>(null);
  const [checking, setChecking] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  // --- Navegación ---
  const [filter, setFilter] = useState<Filter>("todos");
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);

  // --- Lectura en voz alta (al reproducir) ---
  const narrator = useNarrator();
  const { speak, stop: stopVoice } = narrator;
  const [voiceOn, setVoiceOn] = useState(true);
  const [voiceFailed, setVoiceFailed] = useState(false);
  const voiceAvailable = narrator.supported && !voiceFailed;
  const useVoice = voiceOn && voiceAvailable;
  const [readingSynthesis, setReadingSynthesis] = useState(false);
  const synthesis = useMemo(() => (moderation ? synthesisScript(moderation) : null), [moderation]);
  const synthesisWord = readingSynthesis && narrator.spoken?.key === SYNTHESIS_KEY ? narrator.spoken : null;
  const resumeRef = useRef<{ turn: number; from: number } | null>(null);

  // --- Prueba de los 28 estados y preferencias de pantalla ---
  const [demo, setDemo] = useState(false);
  const reducedMotion = useReducedMotion();
  const narrow = useNarrow();

  const busy = status === "loading" || status === "moderating";
  const isEmpty = question.trim().length === 0;
  // Pasos navegables: los turnos y, cuando llega, la conclusión de la moderadora.
  const steps = useMemo<Step[]>(
    () => (moderation && status === "done" ? [...turns, conclusionStep(moderation, turns.length + 1)] : turns),
    [turns, moderation, status],
  );
  const visible = useMemo(() => visibleTurns(steps, filter), [steps, filter]);
  const current: Step | undefined = visible[Math.min(index, visible.length - 1)];
  const atEnd = index >= visible.length - 1;
  // Total del contador: mientras se genera, los turnos previstos (y la conclusión); después, los recibidos.
  const plannedVisible =
    filter === "todos" ? plannedTurns + 1 : filter === "deepseek" ? 1 : plannedTurns / 2;
  const total = busy ? Math.max(plannedVisible, visible.length) : visible.length;

  // Si el usuario está en el último turno visible, sigue «en directo» a los turnos que van llegando.
  // Durante la reproducción no salta al turno nuevo a mitad de lectura: solo si ya terminó el último
  // (waitingRef) avanza al que acaba de llegar.
  const followRef = useRef(true);
  const filterRef = useRef<Filter>("todos");
  const playingRef = useRef(false);
  const waitingRef = useRef(false);
  const liveRef = useRef({ atEnd, busy });
  useEffect(() => {
    followRef.current = visible.length === 0 || index >= visible.length - 1;
    filterRef.current = filter;
    playingRef.current = playing;
    liveRef.current = { atEnd, busy };
    if (!playing) waitingRef.current = false;
  }, [index, visible.length, filter, playing, atEnd, busy]);

  const addTurn = useCallback((turn: Turn) => {
    setTurns((prev) => {
      const next = [...prev, turn];
      if (followRef.current && (!playingRef.current || waitingRef.current)) {
        waitingRef.current = false;
        setIndex(Math.max(0, visibleTurns(next, filterRef.current).length - 1));
      }
      return next;
    });
  }, []);

  // La conclusión es el último paso: si el usuario seguía «en directo» (o la reproducción esperaba), salta a ella.
  const showConclusion = useCallback((m: Moderation, finalTurns: Turn[]) => {
    setModeration(m);
    setStatus("done");
    const f = filterRef.current;
    const follows = followRef.current && (!playingRef.current || waitingRef.current);
    if (follows && (f === "todos" || f === "deepseek")) setIndex(f === "todos" ? finalTurns.length : 0);
    else if (waitingRef.current) setPlaying(false); // con otro filtro, la conclusión no es visible: fin
    waitingRef.current = false;
  }, []);

  /** Carga la prueba de los 28 estados en el mismo estado que un debate real. */
  function loadDemo() {
    abortRef.current?.abort();
    setTurns(DEMO_TURNS);
    setModeration(null);
    setFailure(null);
    setIndex(0);
    setFilter("todos");
    setPlaying(false);
    setReadingSynthesis(false);
    followRef.current = false;
    filterRef.current = "todos";
    setPlannedTurns(DEMO_TURNS.length);
    setDebateQuestion(DEMO_QUESTION);
    setModerationVia(null);
    setStatus("done");
    setDemo(true);
    requestAnimationFrame(() => document.getElementById("stage-title")?.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" }));
  }

  // Enlace directo a la prueba: https://debate-de-ia.vercel.app/#prueba-28
  useEffect(() => {
    const check = () => {
      if (window.location.hash === "#prueba-28") loadDemo();
    };
    const t = setTimeout(check, 0);
    window.addEventListener("hashchange", check);
    return () => {
      clearTimeout(t);
      window.removeEventListener("hashchange", check);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al abrir la página o cambiar el enlace
  }, []);

  async function startDebate() {
    if (isEmpty) {
      // Pregunta vacía o solo espacios: no se envía ninguna petición.
      setTriedEmpty(true);
      questionRef.current?.focus();
      return;
    }
    if (busy) return;

    // Reinicio: turno, filtro, reproducción y resultados anteriores.
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setTurns([]);
    setModeration(null);
    setFailure(null);
    setIndex(0);
    setFilter("todos");
    setPlaying(false);
    setReadingSynthesis(false);
    followRef.current = true;
    filterRef.current = "todos";
    setPlannedTurns(rounds * 2);
    setDebateQuestion(question.trim());
    setStatus("loading");
    setModerationVia(null);
    setDemo(false);

    const fail = (payload: ErrorResponse) => {
      setFailure(payload);
      setStatus("error");
    };

    // Antes de llamar a OpenAI y Mistral: ¿quién puede generar la síntesis?
    setChecking(true);
    const via = await chooseModeration();
    setChecking(false);
    if (ctrl.signal.aborted) return;
    if (typeof via !== "string") return fail(via);
    setModerationVia(via);

    try {
      const res = await fetch("/api/debate", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
        body: JSON.stringify({ question, profiles, rounds, moderation: via }),
        signal: ctrl.signal,
      });
      if (!res.ok || !res.body) return fail((await res.json()) as ErrorResponse);

      let finished = false;
      for await (const line of ndjsonLines(res.body)) {
        const event = JSON.parse(line) as DebateStreamEvent;
        if (event.type === "start") {
          setPlannedTurns(event.totalTurns);
          setDebateQuestion(event.question);
        } else if (event.type === "turn") {
          addTurn(event.turn);
        } else if (event.type === "moderating") {
          setStatus("moderating");
        } else if (event.type === "result") {
          finished = true;
          setTurns(event.result.turns);
          if (event.result.moderation) {
            showConclusion(event.result.moderation, event.result.turns);
          } else {
            // Respaldo: la síntesis la genera el Ollama de este ordenador.
            setStatus("moderating");
            try {
              showConclusion(await moderateInBrowser(event.result.question, event.result.turns, ctrl.signal), event.result.turns);
            } catch (err) {
              if ((err as Error).name === "AbortError") return;
              const help = err instanceof OllamaBrowserError ? err.help : [];
              const badJson = /JSON|vacía/.test((err as Error).message);
              fail({
                requestId: event.result.requestId,
                error: {
                  code: badJson ? "PROVIDER_BAD_RESPONSE" : "PROVIDER_UNAVAILABLE",
                  failedPart: "ollama",
                  stage: "moderacion",
                  message: `DeepSeek (Ollama de este ordenador): ${(err as Error).message}`,
                  details: help.length ? help : undefined,
                },
                partialTurns: event.result.turns,
              });
            }
          }
        } else if (event.type === "error") {
          finished = true;
          fail({ requestId: event.requestId, error: event.error, partialTurns: event.partialTurns });
        }
      }
      if (!finished) {
        fail({
          requestId: "-",
          error: { code: "INTERNAL_ERROR", failedPart: "servidor", message: "La conexión con el servidor se cortó antes de terminar." },
        });
      }
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      fail({
        requestId: "-",
        error: { code: "PROVIDER_UNAVAILABLE", failedPart: "servidor", message: "No se pudo contactar con el servidor de la app." },
      });
    }
  }

  // --- Navegación ---
  const goTo = useCallback((i: number) => setIndex(Math.max(0, Math.min(i, visible.length - 1))), [visible.length]);
  const prev = () => goTo(index - 1);
  const next = () => goTo(index + 1);

  function changeFilter(f: Filter) {
    setFilter(f);
    setIndex(0);
    setPlaying(false);
  }

  function togglePlay() {
    if (playing) return setPlaying(false);
    setReadingSynthesis(false);
    if (atEnd && !busy) setIndex(0); // al final: vuelve a empezar
    setPlaying(true);
  }

  // Al terminar un turno (leído en voz alta o por tiempo): siguiente turno; en el último, para,
  // o espera al que se está generando (addTurn avanzará cuando llegue).
  const finishTurn = useCallback(() => {
    const { atEnd: last, busy: generating } = liveRef.current;
    if (!last) setIndex((i) => i + 1);
    else if (!generating) setPlaying(false);
    else waitingRef.current = true;
  }, []);

  const currentTurn = current?.turn;
  const currentText = current?.texto;
  const currentSpeaker = current?.modelo;
  const currentProfile = current?.profileName;

  // Sin voz: avanza al ritmo de lectura.
  useEffect(() => {
    if (!playing || useVoice || currentText === undefined) return;
    const timer = setTimeout(finishTurn, readingTime(currentText));
    return () => clearTimeout(timer);
  }, [playing, useVoice, currentTurn, currentText, finishTurn]);

  // Con voz: lee el turno (primero quién habla) y avanza al terminar. Pausar guarda la posición para retomar.
  useEffect(() => {
    if (!playing || !useVoice || currentTurn === undefined || currentText === undefined || !currentSpeaker) return;
    const from = resumeRef.current?.turn === currentTurn ? resumeRef.current.from : 0;
    resumeRef.current = null;
    speak({
      key: currentTurn,
      text: parseRich(currentText).plain,
      from,
      who: currentSpeaker,
      intro: `${LABEL[currentSpeaker]}, ${currentProfile}.`,
      onDone: finishTurn,
      onFail: () => setVoiceFailed(true),
    });
    return () => {
      resumeRef.current = { turn: currentTurn, from: stopVoice() };
    };
  }, [playing, useVoice, currentTurn, currentText, currentSpeaker, currentProfile, speak, stopVoice, finishTurn]);

  // La síntesis se lee con la voz de DeepSeek; para la reproducción de los turnos (y al revés).
  function toggleSynthesis() {
    if (readingSynthesis) return setReadingSynthesis(false);
    setPlaying(false);
    setReadingSynthesis(true);
  }

  useEffect(() => {
    if (!readingSynthesis || !synthesis) return;
    speak({
      key: SYNTHESIS_KEY,
      text: synthesis.plain,
      from: 0,
      who: "deepseek",
      intro: "Síntesis de la moderadora.",
      onDone: () => setReadingSynthesis(false),
      onFail: () => {
        setVoiceFailed(true);
        setReadingSynthesis(false);
      },
    });
    return () => {
      stopVoice();
    };
  }, [readingSynthesis, synthesis, speak, stopVoice]);

  function onNavKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      prev();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      next();
    }
  }

  const hasDebate = status !== "idle";

  return (
    <>
      <header className={styles.hero}>
        <div className={styles.heroInner}>
          <span className={styles.kicker}>OpenAI · Mistral · DeepSeek</span>
          <h1>
            Mesa de debate <span className={styles.highlight}>IA</span>
          </h1>
          <p>Plantea una pregunta, elige cómo argumenta cada modelo, recorre el debate turno a turno y consulta la conclusión de la moderadora.</p>
        </div>
      </header>

      <main className={styles.main}>
        {/* ---------------- Configuración ---------------- */}
        <form
          className={styles.config}
          aria-labelledby="config-title"
          onSubmit={(e) => {
            e.preventDefault();
            void startDebate();
          }}
        >
          <h2 id="config-title" className={styles.panelTitle}>
            Configuración
          </h2>

          <label className={styles.field} htmlFor="question">
            <span className={styles.label}>Pregunta del debate</span>
          </label>
          <textarea
            id="question"
            ref={questionRef}
            className={styles.input}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                void startDebate();
              } else if (e.key === "Tab" && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && question === "") {
                // Campo vacío (se ve la sugerencia): Tab la escribe y el foco se queda aquí.
                // Con texto, Tab funciona como siempre y pasa al siguiente control (no atrapa el foco).
                e.preventDefault();
                setQuestion(SUGGESTION);
              }
            }}
            rows={2}
            maxLength={500}
            placeholder={`Por ejemplo: ${SUGGESTION}`}
            aria-invalid={triedEmpty && isEmpty}
            aria-describedby="question-help start-shortcut"
          />
          {triedEmpty && isEmpty && question !== "" ? (
            <p id="question-help" className={styles.fieldError}>
              Escribe una pregunta: una pregunta vacía o con solo espacios no se envía.
            </p>
          ) : question === "" ? (
            // Indicativo de autocompletar: la tecla Tab, visible mientras se ve la sugerencia. También se puede
            // pulsar (en el móvil no hay tecla Tab); tabIndex -1 para no añadir una parada más al recorrer con Tab.
            <p id="question-help" className={triedEmpty ? styles.fieldError : styles.tabHint}>
              {triedEmpty && <>Escribe una pregunta o usa la sugerida: </>}
              <button
                type="button"
                tabIndex={-1}
                className={styles.kbd}
                onClick={() => {
                  setQuestion(SUGGESTION);
                  questionRef.current?.focus();
                }}
              >
                Tab ↹
              </button>{" "}
              para escribir la pregunta sugerida
            </p>
          ) : (
            <p id="question-help" className={styles.fieldHelp} />
          )}

          <div className={styles.fighters}>
            {(["openai", "mistral"] as const).map((who) => {
              const p = PERSONALITIES[profiles[who]];
              const id = `profile-${who}`;
              return (
                <div key={who} className={`${styles.fighter} ${styles[who]}`}>
                  <div className={styles.fighterHead}>
                    <RobotAvatar who={who} size={52} expression={busy ? "waiting-spin" : "idle"} reducedMotion={reducedMotion} />
                    <label htmlFor={id}>
                      <span className={styles.fighterName}>{LABEL[who]}</span>
                      <span className={styles.fighterRole}>
                        Personalidad{voiceAvailable && narrator.voiceNames[who] ? ` · voz ${narrator.voiceNames[who]}` : ""}
                      </span>
                    </label>
                  </div>
                  <select
                    id={id}
                    className={styles.input}
                    value={profiles[who]}
                    onChange={(e) => setProfiles({ ...profiles, [who]: e.target.value as PersonalityId })}
                    aria-describedby={`${id}-desc`}
                  >
                    {PERSONALITY_IDS.map((pid) => (
                      <option key={pid} value={pid}>
                        {PERSONALITIES[pid].name}
                      </option>
                    ))}
                  </select>
                  <p id={`${id}-desc`} className={styles.fighterDesc} aria-live="polite">
                    {p.summary}
                  </p>
                </div>
              );
            })}
          </div>

          <div className={styles.actions}>
            <div className={styles.rounds} role="radiogroup" aria-labelledby="rounds-label">
              <span id="rounds-label" className={styles.label}>
                Rondas
              </span>
              {[1, 2, 3].map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={rounds === n}
                  aria-label={`${n} ${n === 1 ? "ronda" : "rondas"} (${n * 2} turnos)`}
                  className={styles.toggle}
                  onClick={() => setRounds(n)}
                >
                  {n}
                </button>
              ))}
            </div>
            <div className={styles.startGroup}>
              <span id="start-shortcut" className={styles.shortcut}>
                <kbd className={styles.kbdStatic}>Ctrl</kbd> + <kbd className={styles.kbdStatic}>Enter</kbd> desde la pregunta
              </span>
              <button type="submit" className={styles.primary} disabled={busy}>
                {checking ? "Comprobando la moderadora…" : busy ? "Generando debate…" : hasDebate ? "Iniciar otro debate" : "Iniciar debate"}
              </button>
            </div>
          </div>
          <p className={styles.demoRow}>
            ¿Solo quieres ver los avatares?{" "}
            <button type="button" className={styles.linkButton} onClick={loadDemo} disabled={busy}>
              Prueba de los 28 estados
            </button>{" "}
            <span className={styles.meta}>(un turno por expresión, sin llamar a ningún modelo)</span>
          </p>
        </form>

        {/* ---------------- Error + reintento ---------------- */}
        {failure && (
          <section className={styles.error} role="alert" aria-labelledby="error-title">
            <header className={styles.errorHead}>
              {failedRobot(failure) && (
                <RobotAvatar who={failedRobot(failure)!} size={48} expression="failure" reducedMotion={reducedMotion} />
              )}
              <h2 id="error-title">Error en {PART_LABEL[failure.error.failedPart] ?? failure.error.failedPart}</h2>
            </header>
            <p>{failure.error.message}</p>
            {failure.error.details && (
              <ul>
                {failure.error.details.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            )}
            <div className={styles.errorActions}>
              <button type="button" className={styles.primary} onClick={() => void startDebate()} disabled={busy}>
                Reintentar
              </button>
              <span className={styles.meta}>
                Se conservan la pregunta y las personalidades. Código {failure.error.code}
                {failure.error.stage ? ` · fase: ${failure.error.stage}` : ""} · petición {failure.requestId}
              </span>
            </div>
          </section>
        )}

        {/* ---------------- Intervenciones ---------------- */}
        {hasDebate && (turns.length > 0 || busy) && (
          <section className={styles.stage} aria-labelledby="stage-title" onKeyDown={onNavKey}>
            <div className={styles.stageHead}>
              <div>
                <h2 id="stage-title" className={styles.panelTitle}>
                  Intervenciones
                </h2>
                <p className={styles.stageQuestion}>«{debateQuestion}»</p>
                {demo && (
                  <p className={styles.demoNote}>
                    Modo prueba: 28 turnos escritos a mano, uno por expresión, repartidos entre los tres avatares. Se
                    recorren y se reproducen igual que un debate real.
                  </p>
                )}
              </div>
              <div className={styles.filter} role="group" aria-label="Filtrar por participante">
                {FILTERS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className={styles.toggle}
                    aria-pressed={filter === f.id}
                    onClick={() => changeFilter(f.id)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Reparto: los tres avatares siempre a la vista. El que habla se destaca y hace play(turno.expresion). */}
            <Cast
              current={current}
              waiting={!current && busy}
              moderating={status === "moderating" && atEnd}
              // Personalidad con la que se generó el debate (de sus turnos), no la que haya ahora en el formulario.
              profiles={{
                openai: turns.find((t) => t.modelo === "openai")?.profileName ?? PERSONALITIES[profiles.openai].name,
                mistral: turns.find((t) => t.modelo === "mistral")?.profileName ?? PERSONALITIES[profiles.mistral].name,
              }}
              size={narrow ? 56 : 84}
              reducedMotion={reducedMotion}
            />

            {current ? (
              <article
                key={`${current.turn}-${filter}`}
                className={`${styles.turn} ${styles[`turn_${current.modelo}`]}`}
                aria-label={`Turno de ${LABEL[current.modelo]}`}
              >
                <div className={styles.bubble}>
                  <header>
                    <span className={`${styles.speaker} ${styles[`speaker_${current.modelo}`]}`}>
                      {current.modelo === "deepseek" ? "DeepSeek · Moderadora" : LABEL[current.modelo]}
                    </span>
                    {current.modelo !== "deepseek" && <span className={styles.badge}>{current.profileName}</span>}
                    <span className={styles.meta}>
                      {current.conclusion ? "Conclusión del debate" : `Intervención ${current.turn}`}
                      {demo ? " · prueba sin IA" : ` · ${current.model} · ${(current.durationMs / 1000).toFixed(1)} s`}
                      {voiceAvailable && narrator.voiceNames[current.modelo] && ` · voz ${narrator.voiceNames[current.modelo]}`}
                    </span>
                  </header>
                  <p>
                    {renderRich(
                      parseRich(current.texto).segments,
                      useVoice && narrator.spoken?.key === current.turn ? narrator.spoken : null,
                    )}
                  </p>
                  <footer className={styles.turnFoot}>
                    <span className={styles.expressionTag} title="Expresión elegida por el modelo para este turno">
                      Expresión: {expressionNote(current)}
                    </span>
                    {current.conclusion && (
                      <a className={styles.toConclusion} href="#synthesis-title">
                        Ver la síntesis completa ↓
                      </a>
                    )}
                  </footer>
                </div>
              </article>
            ) : (
              <div className={styles.waiting} role="status">
                <p>
                  {busy
                    ? "Generando la primera intervención…"
                    : `No hay intervenciones de ${filter === "todos" ? "ningún participante" : LABEL[filter]}.`}
                </p>
              </div>
            )}

            <div className={styles.navBar}>
              <button type="button" className={styles.navButton} onClick={prev} aria-disabled={!current || index === 0}>
                ← Anterior
              </button>
              <p className={styles.counter} aria-live="polite">
                {visible.length > 0 ? `Turno ${Math.min(index, visible.length - 1) + 1} de ${total}` : `Turno 0 de ${total}`}
                {filter !== "todos" && <span className={styles.counterNote}> · solo {LABEL[filter]}</span>}
                {busy && atEnd && <span className={styles.counterNote}> · generando el siguiente…</span>}
              </p>
              <button type="button" className={styles.navButton} onClick={next} aria-disabled={!current || atEnd}>
                Siguiente →
              </button>
              <button
                type="button"
                className={styles.playButton}
                onClick={togglePlay}
                disabled={visible.length < 2 && !busy}
                aria-pressed={playing}
              >
                {playing ? "❚❚ Pausar" : "▶ Reproducir"}
              </button>
              {voiceAvailable && (
                <button
                  type="button"
                  className={`${styles.toggle} ${styles.voiceButton}`}
                  aria-pressed={voiceOn}
                  onClick={() => setVoiceOn((v) => !v)}
                  title="Al reproducir, lee cada intervención en voz alta y resalta la palabra que se está leyendo"
                >
                  Leer en voz alta
                </button>
              )}
            </div>
            {voiceFailed && (
              <p className={styles.keysHelp} role="status">
                La voz del navegador no ha respondido: la reproducción sigue sin voz, al ritmo de lectura.
              </p>
            )}

            {visible.length > 0 && (
              <ol className={styles.timeline} aria-label="Turnos del debate">
                {visible.map((t, i) => (
                  <li key={t.turn}>
                    <button
                      type="button"
                      className={`${styles.dot} ${styles[`dot_${t.modelo}`]}`}
                      aria-current={i === index ? "step" : undefined}
                      aria-label={
                        t.conclusion
                          ? `Ir a la conclusión de la moderadora`
                          : `Ir al turno ${i + 1}: ${LABEL[t.modelo]}, ${t.profileName}, ${EXPRESSION_LABEL[t.expresion].toLowerCase()}`
                      }
                      title={t.conclusion ? "Conclusión" : `${LABEL[t.modelo]} · ${EXPRESSION_LABEL[t.expresion]}`}
                      onClick={() => goTo(i)}
                    >
                      {t.conclusion ? "C" : i + 1}
                    </button>
                  </li>
                ))}
              </ol>
            )}
            <p className={styles.keysHelp}>Usa ← y → para cambiar de turno.</p>
          </section>
        )}

        {/* ---------------- Síntesis de la moderadora ---------------- */}
        {(status === "moderating" || (status === "loading" && turns.length > 0)) && (
          <section className={styles.synthesisPending} role="status">
            <RobotAvatar who="deepseek" size={52} expression="think" reducedMotion={reducedMotion} />
            <p>
              <strong>DeepSeek prepara la conclusión.</strong>{" "}
              {status === "moderating"
                ? "Ya puedes recorrer las intervenciones mientras tanto."
                : "Empezará cuando terminen las intervenciones."}
              {moderationVia === "navegador" &&
                " Se genera con el Ollama de este ordenador, porque ahora mismo el servidor no tiene acceso a Ollama."}
            </p>
          </section>
        )}

        {moderation && status === "done" && (
          <section className={styles.moderation} aria-labelledby="synthesis-title">
            <header className={styles.moderationHead}>
              <RobotAvatar who="deepseek" size={64} expression={moderation.expresion} reducedMotion={reducedMotion} />
              <div>
                <h2 id="synthesis-title" tabIndex={-1}>Síntesis de la moderadora</h2>
                <p className={styles.metaLight}>
                  DeepSeek · {moderation.model} · Ollama {moderation.via === "navegador" ? "de este ordenador" : "del servidor"} ·{" "}
                  {(moderation.durationMs / 1000).toFixed(1)} s
                  {voiceAvailable && narrator.voiceNames.deepseek && ` · voz ${narrator.voiceNames.deepseek}`}
                </p>
              </div>
              {voiceAvailable && (
                <button
                  type="button"
                  className={styles.listenButton}
                  aria-pressed={readingSynthesis}
                  onClick={toggleSynthesis}
                >
                  {readingSynthesis ? "❚❚ Detener lectura" : "▶ Escuchar la síntesis"}
                </button>
              )}
            </header>
            <div className={styles.verdict}>
              <div className={styles.agree}>
                <h3>Acuerdos</h3>
                <ul>
                  {synthesis!.items.agree.map((p) => (
                    <li key={p.start}>{renderRich([{ text: p.text, kind: "plain", start: p.start }], synthesisWord)}</li>
                  ))}
                </ul>
              </div>
              <div className={styles.disagree}>
                <h3>Desacuerdos</h3>
                <ul>
                  {synthesis!.items.disagree.map((p) => (
                    <li key={p.start}>{renderRich([{ text: p.text, kind: "plain", start: p.start }], synthesisWord)}</li>
                  ))}
                </ul>
              </div>
            </div>
            <div className={styles.openQuestion}>
              <h3>Cuestión abierta</h3>
              <p>
                {renderRich(
                  [{ text: synthesis!.items.open.text, kind: "plain", start: synthesis!.items.open.start }],
                  synthesisWord,
                )}
              </p>
            </div>
          </section>
        )}

        {moderation && status === "done" && (
          <BrowserModeration question={debateQuestion} turns={turns} />
        )}
      </main>
    </>
  );
}

/**
 * Decide quién generará la síntesis ANTES de gastar llamadas de pago:
 * 1. El servidor, si llega a Ollama (este equipo encendido con el túnel): lo que pide el enunciado.
 * 2. Si no, el navegador, si en este ordenador hay un Ollama con el modelo y permiso para esta web.
 * 3. Si ninguno: error claro, sin llamar a OpenAI ni a Mistral.
 */
async function chooseModeration(): Promise<ModerationMode | ErrorResponse> {
  try {
    const res = await fetch("/api/health", { cache: "no-store", signal: AbortSignal.timeout(20_000) });
    const health = (await res.json()) as { ollama?: { reachable?: boolean; modelInstalled?: boolean } };
    if (health.ollama?.reachable && health.ollama.modelInstalled) return "servidor";
  } catch {
    // Sin respuesta del servidor: se prueba con el navegador.
  }
  try {
    await checkBrowserOllama();
    return "navegador";
  } catch (err) {
    const e = err instanceof OllamaBrowserError ? err : null;
    return {
      requestId: "-",
      error: {
        code: "PROVIDER_UNAVAILABLE",
        failedPart: "ollama",
        stage: "comprobacion",
        message:
          "La moderadora (DeepSeek en Ollama) no está disponible: el servidor no llega a su Ollama y este navegador " +
          "tampoco puede usar uno en este ordenador. No se ha llamado a OpenAI ni a Mistral.",
        details: e ? [e.message, ...e.help] : undefined,
      },
    };
  }
}

async function* ndjsonLines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (line) yield line;
    }
  }
  if (buffer.trim()) yield buffer.trim();
}

/** Robot de la parte que ha fallado (ninguno si el fallo es de validación o del servidor). */
function failedRobot(failure: ErrorResponse): RobotWho | null {
  const part = failure.error.failedPart;
  return part === "openai" || part === "mistral" ? part : part === "ollama" ? "deepseek" : null;
}

/** Extra (prompt de Vercel): la síntesis generada desde el navegador con streamReply(). */
function BrowserModeration({ question, turns }: { question: string; turns: Turn[] }) {
  const [provider, setProvider] = useState<StreamProvider>("ollama");
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  async function run() {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setText("");
    setErr("");
    setBusy(true);
    const transcript = turns.map((t) => `${LABEL[t.modelo]} (${t.profileName}): ${t.texto}`).join("\n\n");
    try {
      for await (const piece of streamReply(
        provider,
        [{ role: "user", content: `Pregunta: «${question}»\n\nDiálogo:\n${transcript}` }],
        ctrl.signal,
        "Eres la moderadora imparcial de un debate. Resume en español: acuerdos, desacuerdos y una cuestión abierta. Sé breve.",
      )) {
        setText((prev) => prev + piece);
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className={styles.extra}>
      <summary>Modo navegador: generar la síntesis en streaming desde este navegador</summary>
      <p className={styles.meta}>
        Con «Ollama» el navegador llama directamente a tu Ollama local; con «OpenAI» pasa por /api/openai para no exponer la
        clave.
      </p>
      <div className={styles.extraRow}>
        <select className={styles.input} value={provider} onChange={(e) => setProvider(e.target.value as StreamProvider)}>
          <option value="ollama">Ollama (directo desde el navegador)</option>
          <option value="openai">OpenAI (vía servidor)</option>
        </select>
        <button type="button" className={styles.secondary} onClick={run} disabled={busy}>
          {busy ? "Generando…" : "Generar síntesis"}
        </button>
      </div>
      {err && <p className={styles.errorText}>{err}</p>}
      {text && <p className={styles.stream}>{text}</p>}
    </details>
  );
}

const SEATS: RobotWho[] = ["openai", "deepseek", "mistral"];

/**
 * Los tres avatares del debate, con su nombre siempre al lado: OpenAI, DeepSeek (moderadora, en el centro) y
 * Mistral. El que tiene el turno visible se destaca con un borde, la etiqueta «Habla ahora» (texto, para que se
 * entienda también con el movimiento reducido) y hace `play(turno.expresion)`; los demás vuelven al reposo.
 */
function Cast({
  current,
  waiting,
  moderating,
  profiles,
  size,
  reducedMotion,
}: {
  current: Step | undefined;
  waiting: boolean;
  moderating: boolean;
  profiles: Record<Debater, string>;
  size: number;
  reducedMotion: boolean;
}) {
  return (
    <ul className={styles.cast} aria-label="Participantes">
      {SEATS.map((who) => {
        const active = current?.modelo === who;
        let expression: Expression = "idle";
        let status = "";
        if (active) {
          expression = current.expresion;
          status = "Habla ahora";
        } else if (waiting && who === "openai") {
          expression = "waiting-spin";
          status = "Preparando su turno…";
        } else if (moderating && who === "deepseek") {
          expression = "waiting-wave";
          status = "Preparando la conclusión…";
        }
        return (
          <li
            key={who}
            className={`${styles.seat} ${styles[`seat_${who}`]} ${active ? styles.seatActive : ""}`}
            aria-current={active ? "true" : undefined}
          >
            <RobotAvatar
              who={who}
              size={who === "deepseek" ? Math.round(size * 1.08) : size}
              expression={expression}
              playKey={active ? current.turn : undefined}
              reducedMotion={reducedMotion}
              className={styles.seatAvatar}
            />
            <span className={styles.seatName}>{LABEL[who]}</span>
            {who === "deepseek" ? (
              <span className={styles.moderatorBadge}>Moderadora</span>
            ) : (
              <span className={styles.seatRole}>{profiles[who]}</span>
            )}
            <span className={styles.seatStatus} aria-hidden={!status}>
              {status ? (active ? <>▶ {status}</> : status) : " "}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
