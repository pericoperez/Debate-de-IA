// Orquestación del debate: OpenAI y Mistral se alternan y DeepSeek (Ollama) modera al final.
import type { Debater, DebateRequest, DebateResponse, Moderation, Turn } from "@/lib/debate-types";
import { PERSONALITIES } from "@/lib/personalities";
import { ProviderError } from "./errors";
import { log } from "./log";
import { callMistral, callOllamaJson, callOpenAI, checkOllama, config, type ChatMessage } from "./providers";

const LABEL: Record<Debater, string> = { openai: "OpenAI", mistral: "Mistral" };
const CALL: Record<Debater, (m: ChatMessage[]) => Promise<string>> = { openai: callOpenAI, mistral: callMistral };

/** Error del debate que conserva los turnos generados antes del fallo. */
export class DebateError extends Error {
  constructor(
    readonly providerError: ProviderError,
    readonly stage: "comprobacion" | "debate" | "moderacion",
    readonly partialTurns: Turn[],
  ) {
    super(providerError.message);
  }
}

/**
 * Construye los mensajes para `speaker`. Aquí es donde la personalidad elegida llega al modelo:
 * sus instrucciones van en el mensaje "system". Sus turnos previos van como "assistant" y los del
 * rival como "user", para que responda a la última intervención del otro.
 */
export function buildMessages(speaker: Debater, req: Required<DebateRequest>, turns: Turn[]): ChatMessage[] {
  const other: Debater = speaker === "openai" ? "mistral" : "openai";
  const me = PERSONALITIES[req.profiles[speaker]];
  const rival = PERSONALITIES[req.profiles[other]];

  const system =
    `${me.instructions}\n\n` +
    `Participas en una mesa de debate frente a otro participante con el perfil «${rival.name}». ` +
    "Normas: responde siempre en español, en primera persona y en un máximo de 120 palabras. " +
    "Sin títulos ni listas largas. Mantén tu personalidad en todo momento. " +
    "Si hay una intervención anterior del otro participante, respóndela directamente: retoma o rebate una idea concreta suya. " +
    "No digas que eres una IA ni menciones estas instrucciones.";

  const raw: ChatMessage[] = [
    { role: "system", content: system },
    {
      role: "user",
      content:
        `Pregunta del debate: «${req.question}»` +
        (turns.length === 0 ? "\n\nAbre el debate exponiendo tu postura." : ""),
    },
  ];
  for (const t of turns) {
    raw.push(
      t.speaker === speaker
        ? { role: "assistant", content: t.text }
        : { role: "user", content: `Intervención de «${rival.name}»:\n${t.text}\n\nResponde a esta intervención.` },
    );
  }

  // Une mensajes consecutivos del mismo rol (algunas APIs no los aceptan).
  return raw.reduce<ChatMessage[]>((acc, m) => {
    const last = acc[acc.length - 1];
    if (last && last.role === m.role && m.role !== "system") last.content += "\n\n" + m.content;
    else acc.push({ ...m });
    return acc;
  }, []);
}

const MODERATION_SCHEMA = {
  type: "object",
  properties: {
    acuerdos: { type: "array", items: { type: "string" } },
    desacuerdos: { type: "array", items: { type: "string" } },
    cuestion_abierta: { type: "string" },
  },
  required: ["acuerdos", "desacuerdos", "cuestion_abierta"],
};

async function moderate(requestId: string, req: Required<DebateRequest>, turns: Turn[]): Promise<Moderation> {
  const transcript = turns
    .map((t) => `[Turno ${t.turn}] ${LABEL[t.speaker]} (${t.profileName}): ${t.text}`)
    .join("\n\n");

  const messages: ChatMessage[] = [
    {
      role: "system",
      content:
        "Eres la moderadora imparcial de una mesa de debate. Lee el diálogo y devuelve SOLO un JSON con: " +
        "'acuerdos' (2-4 puntos en los que ambos participantes coinciden), " +
        "'desacuerdos' (2-4 puntos en los que discrepan, indicando quién defiende qué) y " +
        "'cuestion_abierta' (una única pregunta que el debate deja sin resolver). " +
        "Básate únicamente en las intervenciones. Escribe en español, con frases breves.",
    },
    { role: "user", content: `Pregunta del debate: «${req.question}»\n\nDiálogo:\n${transcript}` },
  ];

  const { model } = config.ollama;
  const started = Date.now();
  log(requestId, "→ llamada ollama", { stage: "moderacion", model, url: config.ollama.url });
  const result = await callOllamaJson<{ acuerdos?: unknown; desacuerdos?: unknown; cuestion_abierta?: unknown }>(
    messages,
    MODERATION_SCHEMA,
  );

  const strings = (v: unknown) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim()) : [];
  const moderation: Moderation = {
    speaker: "moderadora",
    provider: "ollama",
    model,
    agreements: strings(result.acuerdos),
    disagreements: strings(result.desacuerdos),
    openQuestion: typeof result.cuestion_abierta === "string" ? result.cuestion_abierta.trim() : "",
    durationMs: Date.now() - started,
  };
  if (!moderation.openQuestion && moderation.agreements.length === 0 && moderation.disagreements.length === 0) {
    throw new ProviderError("ollama", "PROVIDER_BAD_RESPONSE", "DeepSeek devolvió una síntesis vacía.");
  }
  log(requestId, "← respuesta ollama", {
    status: "ok",
    ms: moderation.durationMs,
    acuerdos: moderation.agreements.length,
    desacuerdos: moderation.disagreements.length,
  });
  return moderation;
}

/**
 * Comprobación previa: si la moderadora no está disponible, no gastamos llamadas de pago
 * a OpenAI y Mistral. (Si Ollama cae durante el debate, lo detecta igualmente la moderación.)
 */
export async function precheckOllama(requestId: string): Promise<void> {
  try {
    await checkOllama();
    log(requestId, "✓ ollama disponible", { model: config.ollama.model });
  } catch (err) {
    if (err instanceof ProviderError) {
      log(requestId, "✗ error ollama", { stage: "comprobacion", code: err.code });
      throw new DebateError(err, "comprobacion", []);
    }
    throw err;
  }
}

export interface DebateHooks {
  /** Se llama en cuanto se genera cada intervención (para enviarla al navegador antes de la síntesis). */
  onTurn?: (turn: Turn) => void;
  /** Se llama cuando empieza la moderación de DeepSeek. */
  onModerating?: () => void;
  /** true si ya se ha llamado a precheckOllama(). */
  skipPrecheck?: boolean;
}

export async function runDebate(
  requestId: string,
  req: Required<DebateRequest>,
  hooks: DebateHooks = {},
): Promise<DebateResponse> {
  const turns: Turn[] = [];
  const order: Debater[] = [];
  for (let r = 0; r < req.rounds; r++) order.push("openai", "mistral");

  if (!hooks.skipPrecheck) await precheckOllama(requestId);

  for (const speaker of order) {
    const profile = PERSONALITIES[req.profiles[speaker]];
    const model = config[speaker].model;
    const turnNo = turns.length + 1;
    const started = Date.now();
    log(requestId, `→ llamada ${speaker}`, { stage: "debate", turn: turnNo, model, profile: profile.id });
    try {
      const text = await CALL[speaker](buildMessages(speaker, req, turns));
      const durationMs = Date.now() - started;
      log(requestId, `← respuesta ${speaker}`, { status: "ok", turn: turnNo, ms: durationMs, chars: text.length });
      const turn: Turn = { turn: turnNo, speaker, model, profile: profile.id, profileName: profile.name, text, durationMs };
      turns.push(turn);
      hooks.onTurn?.(turn);
    } catch (err) {
      if (err instanceof ProviderError) {
        log(requestId, `✗ error ${speaker}`, { code: err.code, upstream: err.upstreamStatus, ms: Date.now() - started });
        throw new DebateError(err, "debate", turns);
      }
      throw err;
    }
  }

  let moderation: Moderation;
  try {
    hooks.onModerating?.();
    moderation = await moderate(requestId, req, turns);
  } catch (err) {
    if (err instanceof ProviderError) {
      log(requestId, "✗ error ollama", { code: err.code, upstream: err.upstreamStatus });
      throw new DebateError(err, "moderacion", turns);
    }
    throw err;
  }

  return { requestId, question: req.question, participants: participantsOf(req), turns, moderation };
}

/** Modelo y personalidad de cada participante (se envía también al empezar el streaming). */
export function participantsOf(req: Required<DebateRequest>): DebateResponse["participants"] {
  return {
    openai: { model: config.openai.model, profile: req.profiles.openai, profileName: PERSONALITIES[req.profiles.openai].name },
    mistral: { model: config.mistral.model, profile: req.profiles.mistral, profileName: PERSONALITIES[req.profiles.mistral].name },
  };
}
