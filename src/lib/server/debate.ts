// Orquestación del debate: OpenAI y Mistral se alternan y DeepSeek (Ollama) modera al final.
import type { Debater, DebateRequest, DebateResponse, Moderation, Turn } from "@/lib/debate-types";
import { expressionCatalogForPrompt, parseIntervention } from "@/lib/expressions";
import { moderationMessages, MODERATION_SCHEMA, type RawModeration, toModeration } from "@/lib/moderation";
import { PERSONALITIES } from "@/lib/personalities";
import { ProviderError } from "./errors";
import { log } from "./log";
import { callMistral, callOllamaJson, callOpenAI, checkOllama, config, type ChatMessage } from "./providers";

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
    "No digas que eres una IA ni menciones estas instrucciones.\n\n" +
    "Formato de respuesta: devuelve SOLO un objeto JSON con dos campos:\n" +
    '- "texto": tu intervención (el texto que se lee en la mesa).\n' +
    '- "expresion": la expresión que mostrará tu avatar mientras se lee. Elígela según el contenido de ESTA ' +
    "intervención y tu actitud hacia lo que ha dicho el otro participante. Tiene que ser exactamente uno de estos valores:\n" +
    expressionCatalogForPrompt() +
    `\nComo personalidad «${me.name}», lo habitual es: ${me.expressionHint} ` +
    "Varía la expresión de un turno a otro si cambia tu actitud. " +
    'Ejemplo de formato: {"texto": "…", "expresion": "wary"}';

  const raw: ChatMessage[] = [
    { role: "system", content: system },
    {
      role: "user",
      content:
        `Pregunta del debate: «${req.question}»` +
        (turns.length === 0 ? "\n\nAbre el debate exponiendo tu postura." : ""),
    },
  ];
  // Los turnos propios se devuelven en el mismo formato JSON que se le pide; los del rival, como texto.
  for (const t of turns) {
    raw.push(
      t.modelo === speaker
        ? { role: "assistant", content: JSON.stringify({ texto: t.texto, expresion: t.expresion }) }
        : { role: "user", content: `Intervención de «${rival.name}»:\n${t.texto}\n\nResponde a esta intervención.` },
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

async function moderate(requestId: string, req: Required<DebateRequest>, turns: Turn[]): Promise<Moderation> {
  const { model } = config.ollama;
  const started = Date.now();
  log(requestId, "→ llamada ollama", { stage: "moderacion", model, url: config.ollama.url });
  const raw = await callOllamaJson<RawModeration>(moderationMessages(req.question, turns), MODERATION_SCHEMA);
  const moderation = toModeration(raw, model, Date.now() - started, "servidor");
  if (!moderation) {
    throw new ProviderError("ollama", "PROVIDER_BAD_RESPONSE", "DeepSeek devolvió una síntesis vacía.");
  }
  log(requestId, "← respuesta ollama", {
    status: "ok",
    ms: moderation.durationMs,
    acuerdos: moderation.agreements.length,
    desacuerdos: moderation.disagreements.length,
    expresion: moderation.expresion,
    ...(moderation.expresionRecibida !== undefined ? { expresionRecibida: moderation.expresionRecibida ?? "(falta)" } : {}),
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

  const inBrowser = req.moderation === "navegador";
  if (!hooks.skipPrecheck && !inBrowser) await precheckOllama(requestId);

  for (const speaker of order) {
    const profile = PERSONALITIES[req.profiles[speaker]];
    const model = config[speaker].model;
    const turnNo = turns.length + 1;
    const started = Date.now();
    log(requestId, `→ llamada ${speaker}`, { stage: "debate", turn: turnNo, model, profile: profile.id });
    try {
      const content = await CALL[speaker](buildMessages(speaker, req, turns));
      const durationMs = Date.now() - started;
      // El modelo genera texto y expresión; el servidor valida la expresión y añade modelo y personalidad.
      const parsed = parseIntervention(content);
      log(requestId, `← respuesta ${speaker}`, {
        status: "ok",
        turn: turnNo,
        ms: durationMs,
        chars: parsed.texto.length,
        expresion: parsed.expresion,
        ...(parsed.expresionRecibida !== undefined ? { expresionRecibida: parsed.expresionRecibida ?? "(falta)", aviso: "expresión no válida → idle" } : {}),
        ...(parsed.textoSinFormato ? { aviso: "respuesta sin JSON: se usa el texto tal cual" } : {}),
      });
      const turn: Turn = {
        turn: turnNo,
        modelo: speaker,
        personalidad: profile.id,
        texto: parsed.texto,
        expresion: parsed.expresion,
        ...(parsed.expresionRecibida !== undefined ? { expresionRecibida: parsed.expresionRecibida } : {}),
        model,
        profileName: profile.name,
        durationMs,
      };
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

  // Síntesis en el navegador: el servidor no llama a Ollama; el navegador la pedirá al Ollama de su ordenador.
  if (inBrowser) {
    log(requestId, "→ moderación en el navegador", { motivo: "el servidor no llega a Ollama" });
    return { requestId, question: req.question, participants: participantsOf(req), turns, moderation: null };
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
