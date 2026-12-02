"use client";

import { useRef, useState } from "react";
import type { Debater, DebateResponse, ErrorResponse, Turn } from "@/lib/debate-types";
import { PERSONALITIES, PERSONALITY_IDS, type PersonalityId } from "@/lib/personalities";
import { streamReply, type StreamProvider } from "@/lib/streamReply";
import styles from "./page.module.css";

const LABEL: Record<Debater, string> = { openai: "OpenAI", mistral: "Mistral" };
const PART_LABEL: Record<string, string> = {
  validacion: "Validación de la petición",
  openai: "OpenAI",
  mistral: "Mistral",
  ollama: "Ollama (DeepSeek, moderadora)",
};

export default function DebateApp() {
  const [question, setQuestion] = useState("¿Debería prohibirse el uso de IA generativa en los exámenes de FP?");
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
    <main className={styles.main}>
      <header className={styles.header}>
        <h1>Mesa de debate IA</h1>
        <p>
          <strong>OpenAI</strong> y <strong>Mistral</strong> debaten con la personalidad que elijas. Al final,{" "}
          <strong>DeepSeek</strong> (en local con Ollama) modera y resume.
        </p>
      </header>

      <form className={styles.card} onSubmit={submit}>
        <label className={styles.field}>
          <span>Pregunta del debate</span>
          <textarea value={question} onChange={(e) => setQuestion(e.target.value)} rows={2} maxLength={500} />
        </label>
        <div className={styles.row}>
          {(["openai", "mistral"] as const).map((who) => (
            <label key={who} className={styles.field}>
              <span>Personalidad de {LABEL[who]}</span>
              <select value={profiles[who]} onChange={(e) => setProfiles({ ...profiles, [who]: e.target.value as PersonalityId })}>
                {PERSONALITY_IDS.map((id) => (
                  <option key={id} value={id}>
                    {PERSONALITIES[id].name}
                  </option>
                ))}
              </select>
              <small>{PERSONALITIES[profiles[who]].summary}</small>
            </label>
          ))}
          <label className={styles.field} style={{ maxWidth: 120 }}>
            <span>Rondas</span>
            <select value={rounds} onChange={(e) => setRounds(Number(e.target.value))}>
              {[1, 2, 3].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
        </div>
        <button className={styles.button} disabled={loading}>
          {loading ? "Debatiendo… (puede tardar un minuto)" : "Empezar debate"}
        </button>
      </form>

      {failure && (
        <section className={`${styles.card} ${styles.error}`} role="alert">
          <h2>Ha fallado: {PART_LABEL[failure.error.failedPart] ?? failure.error.failedPart}</h2>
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
          <Turns turns={result.turns} />
          <section className={`${styles.card} ${styles.moderation}`}>
            <h2>Síntesis de la moderadora</h2>
            <p className={styles.meta}>
              DeepSeek · {result.moderation.model} vía Ollama · {(result.moderation.durationMs / 1000).toFixed(1)} s
            </p>
            <h3>Acuerdos</h3>
            <ul>
              {result.moderation.agreements.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
            <h3>Desacuerdos</h3>
            <ul>
              {result.moderation.disagreements.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
            <h3>Cuestión abierta</h3>
            <p>{result.moderation.openQuestion}</p>
          </section>
          <BrowserModeration result={result} />
        </>
      )}
    </main>
  );
}

function Turns({ turns }: { turns: Turn[] }) {
  return (
    <section className={styles.turns}>
      {turns.map((t) => (
        <article key={t.turn} className={`${styles.turn} ${styles[t.speaker]}`}>
          <header>
            <strong>
              {LABEL[t.speaker]} · {t.profileName}
            </strong>
            <span className={styles.meta}>
              turno {t.turn} · {t.model} · {(t.durationMs / 1000).toFixed(1)} s
            </span>
          </header>
          <p>{t.text}</p>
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
    <details className={styles.card}>
      <summary>Modo navegador (para Vercel): moderar en streaming desde este navegador</summary>
      <p className={styles.meta}>
        Con «Ollama» el navegador llama directamente a tu Ollama local; con «OpenAI» pasa por /api/openai para no exponer la
        clave.
      </p>
      <div className={styles.row}>
        <select value={provider} onChange={(e) => setProvider(e.target.value as StreamProvider)}>
          <option value="ollama">Ollama (directo desde el navegador)</option>
          <option value="openai">OpenAI (vía servidor)</option>
        </select>
        <button type="button" className={styles.button} onClick={run} disabled={busy}>
          {busy ? "Generando…" : "Generar síntesis"}
        </button>
      </div>
      {err && <p className={styles.errorText}>{err}</p>}
      {text && <p className={styles.stream}>{text}</p>}
    </details>
  );
}
