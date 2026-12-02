// Moderación de DeepSeek: instrucciones, esquema JSON y lectura de la respuesta.
// Código compartido (sin secretos ni dependencias de servidor) para que la síntesis sea idéntica tanto si
// la pide el servidor (Ollama de este equipo, por el túnel) como si la pide el navegador (Ollama del
// ordenador de quien usa la web, cuando el servidor no llega a Ollama).
import type { Moderation, Turn } from "./debate-types";
import { EXPRESSIONS, expressionCatalogForPrompt, validExpression } from "./expressions";

export interface ModerationMessage {
  role: "system" | "user";
  content: string;
}

const LABEL = { openai: "OpenAI", mistral: "Mistral", deepseek: "DeepSeek" } as const;

/** Salida estructurada que se pide a Ollama (`format`). */
export const MODERATION_SCHEMA = {
  type: "object",
  properties: {
    acuerdos: { type: "array", items: { type: "string" } },
    desacuerdos: { type: "array", items: { type: "string" } },
    cuestion_abierta: { type: "string" },
    expresion: { type: "string", enum: [...EXPRESSIONS] },
  },
  required: ["acuerdos", "desacuerdos", "cuestion_abierta", "expresion"],
};

export function moderationMessages(question: string, turns: Turn[]): ModerationMessage[] {
  const transcript = turns
    .map((t) => `[Turno ${t.turn}] ${LABEL[t.modelo]} (${t.profileName}): ${t.texto}`)
    .join("\n\n");
  return [
    {
      role: "system",
      content:
        "Eres la moderadora imparcial de una mesa de debate. Lee el diálogo y devuelve SOLO un JSON con: " +
        "'acuerdos' (2-4 puntos en los que ambos participantes coinciden), " +
        "'desacuerdos' (2-4 puntos en los que discrepan, indicando quién defiende qué) y " +
        "'cuestion_abierta' (una única pregunta que el debate deja sin resolver). " +
        "Básate únicamente en las intervenciones. Escribe en español, con frases breves.\n\n" +
        "Además, tu avatar muestra una expresión al presentar la conclusión. Elige en el campo 'expresion' UNO de estos " +
        "valores según cómo haya ido el debate (por ejemplo: success si hubo un acuerdo claro, ponder si quedan muchas dudas, " +
        "dizzy si fue confuso, observe si las posturas siguen lejos):\n" +
        expressionCatalogForPrompt(),
    },
    { role: "user", content: `Pregunta del debate: «${question}»\n\nDiálogo:\n${transcript}` },
  ];
}

export interface RawModeration {
  acuerdos?: unknown;
  desacuerdos?: unknown;
  cuestion_abierta?: unknown;
  expresion?: unknown;
}

/** Convierte el JSON de DeepSeek en la síntesis. Devuelve null si viene vacía. */
export function toModeration(
  raw: RawModeration,
  model: string,
  durationMs: number,
  via: NonNullable<Moderation["via"]>,
): Moderation | null {
  const strings = (v: unknown) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim()) : [];
  const moderation: Moderation = {
    speaker: "moderadora",
    ...validExpression(raw.expresion),
    provider: "ollama",
    model,
    via,
    agreements: strings(raw.acuerdos),
    disagreements: strings(raw.desacuerdos),
    openQuestion: typeof raw.cuestion_abierta === "string" ? raw.cuestion_abierta.trim() : "",
    durationMs,
  };
  const empty = !moderation.openQuestion && moderation.agreements.length === 0 && moderation.disagreements.length === 0;
  return empty ? null : moderation;
}
