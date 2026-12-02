"use client";

import { useRef, useState } from "react";
import type { Debater, DebateResponse, ErrorResponse, Turn } from "@/lib/debate-types";
import { PERSONALITIES, PERSONALITY_IDS, type PersonalityId } from "@/lib/personalities";
import { streamReply, type StreamProvider } from "@/lib/streamReply";
import RobotAvatar, { type RobotWho } from "./RobotAvatar";
import styles from "./page.module.css";

const LABEL: Record<Debater, string> = { openai: "OpenAI", mistral: "Mistral" };
const PART_LABEL: Record<string, string> = {
  validacion: "la validación de la petición",
  openai: "OpenAI",
  mistral: "Mistral",
  ollama: "Ollama (DeepSeek, la moderadora)",
};

export default function DebateApp() {
  const [question, setQuestion] = useState("");
  const [profiles, setProfiles] = useState<Record<Debater, PersonalityId>>({ openai: "optimista", mistral: "esceptica" });
  const [rounds, setRounds] = useState(2);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<DebateResponse | null>(null);
  const [failure, setFailure] = useState<ErrorResponse | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setResult(null);
    setFailure(null);
    try {
      const res = await fetch("/api/debate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, profiles, rounds }),
      });
      const data = await res.json();
      if (res.ok) setResult(data as DebateResponse);
      else setFailure(data as ErrorResponse);
    } catch {
      setFailure({
        requestId: "-",
        error: { code: "PROVIDER_UNAVAILABLE", failedPart: "validacion", message: "No se pudo contactar con el servidor de la app." },
      });
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <header className={styles.hero}>
        <div className={styles.heroInner}>
          <span className={styles.kicker}>OpenAI · Mistral · DeepSeek</span>
          <h1>
            Mesa de debate <span className={styles.highlight}>IA</span>
          </h1>
          <p>Plantea una pregunta, asigna una personalidad a cada modelo y obtén una síntesis moderada del debate.</p>
          <div className={styles.cast}>
            <span className={`${styles.chip} ${styles.chipOpenai}`}>OpenAI</span>
            <span className={styles.vs}>vs</span>
            <span className={`${styles.chip} ${styles.chipMistral}`}>Mistral</span>
            <span className={styles.vs}>·</span>
            <span className={`${styles.chip} ${styles.chipDeepseek}`}>Modera DeepSeek</span>
          </div>
        </div>
      </header>

      <main className={styles.main}>
        <form className={styles.card} onSubmit={submit}>
          <label className={styles.field}>
            <span className={styles.label}>Pregunta del debate</span>
            <textarea
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              rows={2}
              maxLength={500}
              placeholder="Por ejemplo: ¿Debería prohibirse el uso de IA generativa en los exámenes de FP?"
            />
          </label>

          <div className={styles.fighters}>
            {(["openai", "mistral"] as const).map((who) => {
              const p = PERSONALITIES[profiles[who]];
              return (
                <label key={who} className={`${styles.fighter} ${styles[who]}`}>
                  <span className={styles.fighterHead}>
                    <RobotAvatar who={who} personality={profiles[who]} size={56} mood={loading ? "waiting" : "idle"} loop />
                    <span>
                      <span className={styles.fighterName}>{LABEL[who]}</span>
                      <span className={styles.fighterRole}>Personalidad</span>
                    </span>
                  </span>
                  <select value={profiles[who]} onChange={(e) => setProfiles({ ...profiles, [who]: e.target.value as PersonalityId })}>
                    {PERSONALITY_IDS.map((id) => (
                      <option key={id} value={id}>
                        {PERSONALITIES[id].name}
                      </option>
                    ))}
                  </select>
                  <small>{p.summary}</small>
                </label>
              );
            })}
          </div>

          <div className={styles.actions}>
            <div className={styles.rounds} role="radiogroup" aria-label="Rondas">
              <span className={styles.label}>Rondas</span>
              {[1, 2, 3].map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={rounds === n}
                  className={rounds === n ? styles.roundActive : styles.round}
                  onClick={() => setRounds(n)}
                >
                  {n}
                </button>
              ))}
            </div>
            <button className={styles.button} disabled={loading}>
              {loading ? "Debatiendo…" : "Iniciar debate"}
            </button>
          </div>
        </form>

        {loading && (
          <section className={styles.loading} aria-live="polite">
            <RobotAvatar who="deepseek" size={52} mood="waiting" />
            <p>
              <strong>Debate en curso.</strong> OpenAI y Mistral intercambian argumentos y DeepSeek elaborará la síntesis. Puede tardar uno o dos minutos.
            </p>
          </section>
        )}

        {failure && (
          <section className={styles.error} role="alert">
            <header className={styles.errorHead}>
              {failedRobot(failure) && <RobotAvatar who={failedRobot(failure)!} size={48} mood="failure" />}
              <h2>Error en {PART_LABEL[failure.error.failedPart] ?? failure.error.failedPart}</h2>
            </header>
            <p>{failure.error.message}</p>
            {failure.error.details && (
              <ul>
                {failure.error.details.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            )}
            <p className={styles.meta}>
              Código {failure.error.code}
              {failure.error.stage ? ` · fase: ${failure.error.stage}` : ""} · petición {failure.requestId}
            </p>
            {failure.partialTurns && failure.partialTurns.length > 0 && <Turns turns={failure.partialTurns} />}
          </section>
        )}

        {result && (
          <>
            <h2 className={styles.sectionTitle}>«{result.question}»</h2>
            <Turns turns={result.turns} />
            <section className={styles.moderation}>
              <header className={styles.moderationHead}>
                <RobotAvatar who="deepseek" size={56} mood="success" />
                <div>
                  <h2>Síntesis de la moderadora</h2>
                  <p className={styles.metaLight}>
                    DeepSeek · {result.moderation.model} vía Ollama · {(result.moderation.durationMs / 1000).toFixed(1)} s
                  </p>
                </div>
              </header>
              <div className={styles.verdict}>
                <div className={styles.agree}>
                  <h3>Acuerdos</h3>
                  <ul>
                    {result.moderation.agreements.map((a) => (
                      <li key={a}>{a}</li>
                    ))}
                  </ul>
                </div>
                <div className={styles.disagree}>
                  <h3>Desacuerdos</h3>
                  <ul>
                    {result.moderation.disagreements.map((d) => (
                      <li key={d}>{d}</li>
                    ))}
                  </ul>
                </div>
              </div>
              <div className={styles.openQuestion}>
                <h3>Cuestión abierta</h3>
                <p>{result.moderation.openQuestion}</p>
              </div>
            </section>
            <BrowserModeration result={result} />
          </>
        )}
      </main>
    </>
  );
}

/** Robot de la parte que ha fallado (ninguno si el fallo es de validación). */
function failedRobot(failure: ErrorResponse): RobotWho | null {
  const part = failure.error.failedPart;
  return part === "openai" || part === "mistral" ? part : part === "ollama" ? "deepseek" : null;
}

function Turns({ turns }: { turns: Turn[] }) {
  return (
    <section className={styles.turns}>
      {turns.map((t) => (
        <article key={t.turn} className={`${styles.turn} ${styles[`turn_${t.speaker}`]}`}>
          <RobotAvatar who={t.speaker} personality={t.profile} size={44} />
          <div className={styles.bubble}>
            <header>
              <strong>
                {LABEL[t.speaker]} · {t.profileName}
              </strong>
              <span className={styles.meta}>
                turno {t.turn} · {t.model} · {(t.durationMs / 1000).toFixed(1)} s
              </span>
            </header>
            <p>{t.text}</p>
          </div>
        </article>
      ))}
    </section>
  );
}

/** Extra (prompt de Vercel): la síntesis generada desde el navegador con streamReply(). */
function BrowserModeration({ result }: { result: DebateResponse }) {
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
    const transcript = result.turns.map((t) => `${LABEL[t.speaker]} (${t.profileName}): ${t.text}`).join("\n\n");
    try {
      for await (const piece of streamReply(
        provider,
        [{ role: "user", content: `Pregunta: «${result.question}»\n\nDiálogo:\n${transcript}` }],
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
        <select value={provider} onChange={(e) => setProvider(e.target.value as StreamProvider)}>
          <option value="ollama">Ollama (directo desde el navegador)</option>
          <option value="openai">OpenAI (vía servidor)</option>
        </select>
        <button type="button" className={styles.buttonSmall} onClick={run} disabled={busy}>
          {busy ? "Generando…" : "Generar síntesis"}
        </button>
      </div>
      {err && <p className={styles.errorText}>{err}</p>}
      {text && <p className={styles.stream}>{text}</p>}
    </details>
  );
}
