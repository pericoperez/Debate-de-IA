// Validación de la configuración del debate. Se ejecuta ANTES de contactar con ningún modelo.
import type { DebateRequest, ModerationMode } from "@/lib/debate-types";
import { isPersonalityId, PERSONALITY_IDS } from "@/lib/personalities";

export const MAX_QUESTION_LENGTH = 500;
export const DEFAULT_ROUNDS = 2;

export type ValidationResult = { ok: true; value: Required<DebateRequest> } | { ok: false; errors: string[] };

export function validateDebateRequest(body: unknown): ValidationResult {
  const errors: string[] = [];

  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, errors: ["El cuerpo de la petición debe ser un objeto JSON."] };
  }
  const input = body as Record<string, unknown>;

  // Pregunta
  const question = typeof input.question === "string" ? input.question.trim() : "";
  if (typeof input.question !== "string") {
    errors.push("Falta el campo 'question' (texto).");
  } else if (question.length === 0) {
    errors.push("La pregunta no puede estar vacía.");
  } else if (question.length > MAX_QUESTION_LENGTH) {
    errors.push(`La pregunta no puede superar ${MAX_QUESTION_LENGTH} caracteres (tiene ${question.length}).`);
  }

  // Perfiles
  const profiles = input.profiles as Record<string, unknown> | undefined;
  if (typeof profiles !== "object" || profiles === null) {
    errors.push("Falta el campo 'profiles' con la personalidad de 'openai' y de 'mistral'.");
  } else {
    for (const who of ["openai", "mistral"] as const) {
      const p = profiles[who];
      if (p === undefined || p === "") {
        errors.push(`Falta la personalidad de '${who}'.`);
      } else if (!isPersonalityId(p)) {
        errors.push(`Perfil desconocido para '${who}': ${JSON.stringify(p)}. Valores válidos: ${PERSONALITY_IDS.join(", ")}.`);
      }
    }
  }

  // Rondas (opcional)
  let rounds = DEFAULT_ROUNDS;
  if (input.rounds !== undefined) {
    if (!Number.isInteger(input.rounds) || (input.rounds as number) < 1 || (input.rounds as number) > 3) {
      errors.push("'rounds' debe ser un número entero entre 1 y 3.");
    } else {
      rounds = input.rounds as number;
    }
  }

  // Quién genera la síntesis (opcional)
  let moderation: ModerationMode = "servidor";
  if (input.moderation !== undefined) {
    if (input.moderation !== "servidor" && input.moderation !== "navegador") {
      errors.push(`'moderation' debe ser "servidor" o "navegador" (recibido: ${JSON.stringify(input.moderation)}).`);
    } else {
      moderation = input.moderation;
    }
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      question,
      profiles: { openai: profiles!.openai, mistral: profiles!.mistral } as DebateRequest["profiles"],
      rounds,
      moderation,
    },
  };
}
