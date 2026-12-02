// POST /api/debate — coordina el debate OpenAI ↔ Mistral y la moderación de DeepSeek (Ollama).
//
// Dos formas de respuesta:
// - Por defecto: un único JSON (DebateResponse o ErrorResponse). Es lo que usan las pruebas con curl.
// - Con la cabecera `Accept: application/x-ndjson`: streaming de eventos (DebateStreamEvent), un JSON por
//   línea, para que la interfaz muestre cada intervención en cuanto existe mientras DeepSeek modera.
// En los dos casos, la validación y la comprobación de Ollama se hacen ANTES de llamar a OpenAI y Mistral
// y sus errores se devuelven como JSON normal con su código HTTP.
// Con `"moderation": "navegador"` el servidor solo hace el debate (no llama a Ollama) y devuelve
// `moderation: null`: la síntesis la genera el navegador con el Ollama de su ordenador (ver README).
import type { DebateResponse, DebateStreamEvent, ErrorResponse } from "@/lib/debate-types";
import { DebateError, participantsOf, precheckOllama, runDebate } from "@/lib/server/debate";
import { log } from "@/lib/server/log";
import { validateDebateRequest } from "@/lib/server/validation";

// Varias llamadas encadenadas a modelos: damos margen a la función en plataformas serverless.
export const maxDuration = 300;

export async function POST(request: Request): Promise<Response> {
  const requestId = crypto.randomUUID().slice(0, 8);
  const streaming = (request.headers.get("accept") ?? "").includes("application/x-ndjson");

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
    modo: streaming ? "streaming" : "json",
    moderacion: req.moderation,
  });

  // 2) Comprobación de Ollama (sin gastar llamadas a OpenAI/Mistral si la moderadora no está).
  if (req.moderation === "servidor") {
    try {
      await precheckOllama(requestId);
    } catch (err) {
      return failure(requestId, err);
    }
  }

  // 3) Debate + moderación.
  const started = Date.now();
  if (!streaming) {
    try {
      const result: DebateResponse = await runDebate(requestId, req, { skipPrecheck: true });
      log(requestId, "✓ debate completado", { turns: result.turns.length, total_ms: Date.now() - started });
      return Response.json(result);
    } catch (err) {
      return failure(requestId, err);
    }
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: DebateStreamEvent) => controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      send({
        type: "start",
        requestId,
        question: req.question,
        participants: participantsOf(req),
        totalTurns: req.rounds * 2,
      });
      try {
        const result = await runDebate(requestId, req, {
          skipPrecheck: true,
          onTurn: (turn) => send({ type: "turn", turn }),
          onModerating: () => send({ type: "moderating" }),
        });
        log(requestId, "✓ debate completado", { turns: result.turns.length, total_ms: Date.now() - started });
        send({ type: "result", result });
      } catch (err) {
        const { status, payload } = describe(requestId, err);
        send({ type: "error", status, ...payload });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/** Convierte un fallo en el JSON de error controlado (y lo registra). */
function describe(requestId: string, err: unknown): { status: number; payload: ErrorResponse } {
  if (err instanceof DebateError) {
    const pe = err.providerError;
    log(requestId, "✗ debate fallido", {
      failed_part: pe.provider,
      stage: err.stage,
      code: pe.code,
      http: pe.httpStatus,
      partial_turns: err.partialTurns.length,
    });
    return {
      status: pe.httpStatus,
      payload: {
        requestId,
        error: { code: pe.code, failedPart: pe.provider, stage: err.stage, message: pe.message },
        partialTurns: err.partialTurns,
      },
    };
  }
  // Error inesperado: no filtramos detalles internos al cliente.
  log(requestId, "✗ error interno", { message: (err as Error)?.message });
  return {
    status: 500,
    payload: {
      requestId,
      error: { code: "INTERNAL_ERROR", failedPart: "servidor", message: "Error interno del servidor." },
    },
  };
}

function failure(requestId: string, err: unknown): Response {
  const { status, payload } = describe(requestId, err);
  return error(status, payload);
}

function error(status: number, payload: ErrorResponse): Response {
  return Response.json(payload, { status });
}
