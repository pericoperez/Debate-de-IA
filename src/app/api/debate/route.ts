// POST /api/debate — coordina el debate OpenAI ↔ Mistral y la moderación de DeepSeek (Ollama).
import type { DebateResponse, ErrorResponse } from "@/lib/debate-types";
import { DebateError, runDebate } from "@/lib/server/debate";
import { log } from "@/lib/server/log";
import { validateDebateRequest } from "@/lib/server/validation";

// Varias llamadas encadenadas a modelos: damos margen a la función en plataformas serverless.
export const maxDuration = 300;

export async function POST(request: Request): Promise<Response> {
  const requestId = crypto.randomUUID().slice(0, 8);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    log(requestId, "✗ rechazada", { motivo: "JSON mal formado", llamadas_a_modelos: 0 });
    return error(400, {
      requestId,
      error: { code: "INVALID_INPUT", failedPart: "validacion", message: "El cuerpo de la petición no es JSON válido." },
    });
  }

  // 1) Validación ANTES de contactar con ningún modelo.
  const validation = validateDebateRequest(body);
  if (!validation.ok) {
    log(requestId, "✗ rechazada", { motivo: validation.errors.join(" | "), llamadas_a_modelos: 0 });
    return error(400, {
      requestId,
      error: {
        code: "INVALID_INPUT",
        failedPart: "validacion",
        message: "La configuración del debate no es válida. No se ha contactado con ningún modelo.",
        details: validation.errors,
      },
    });
  }

  const req = validation.value;
  log(requestId, "petición recibida", {
    question_chars: req.question.length,
    openai_profile: req.profiles.openai,
    mistral_profile: req.profiles.mistral,
    rounds: req.rounds,
  });

  // 2) Debate + moderación.
  const started = Date.now();
  try {
    const result: DebateResponse = await runDebate(requestId, req);
    log(requestId, "✓ debate completado", { turns: result.turns.length, total_ms: Date.now() - started });
    return Response.json(result);
  } catch (err) {
    if (err instanceof DebateError) {
      const pe = err.providerError;
      log(requestId, "✗ debate fallido", {
        failed_part: pe.provider,
        stage: err.stage,
        code: pe.code,
        http: pe.httpStatus,
        partial_turns: err.partialTurns.length,
      });
      return error(pe.httpStatus, {
        requestId,
        error: { code: pe.code, failedPart: pe.provider, stage: err.stage, message: pe.message },
        partialTurns: err.partialTurns,
      });
    }
    // Error inesperado: no filtramos detalles internos al cliente.
    log(requestId, "✗ error interno", { message: (err as Error)?.message });
    return Response.json({ requestId, error: { code: "INTERNAL_ERROR", message: "Error interno del servidor." } }, { status: 500 });
  }
}

function error(status: number, payload: ErrorResponse): Response {
  return Response.json(payload, { status });
}
