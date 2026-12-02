// POST /api/openai — proxy de streaming hacia OpenAI para el modo navegador (lib/streamReply.ts).
// Existe para que la API key se quede en el servidor: el navegador solo recibe texto.
import { config } from "@/lib/server/providers";

export const maxDuration = 60;

interface Msg {
  role: "system" | "user" | "assistant";
  content: string;
}

function isMessages(v: unknown): v is Msg[] {
  return (
    Array.isArray(v) &&
    v.length > 0 &&
    v.length <= 30 &&
    v.every(
      (m) =>
        m && ["system", "user", "assistant"].includes(m.role) && typeof m.content === "string" && m.content.length <= 20_000,
    )
  );
}

const fail = (status: number, message: string) => Response.json({ error: { failedPart: "openai", message } }, { status });

export async function POST(request: Request): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { messages?: unknown } | null;
  if (!isMessages(body?.messages)) return fail(400, "'messages' debe ser una lista de mensajes {role, content}.");

  const key = process.env.OPENAI_API_KEY;
  if (!key) return fail(503, "Falta OPENAI_API_KEY en el servidor.");

  let upstream: Response;
  try {
    upstream = await fetch(config.openai.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: config.openai.model, messages: body.messages, stream: true, max_completion_tokens: 600 }),
      signal: AbortSignal.timeout(config.timeoutMs),
    });
  } catch (err) {
    return (err as Error).name === "TimeoutError"
      ? fail(504, "OpenAI no respondió a tiempo.")
      : fail(503, "No se pudo conectar con OpenAI.");
  }
  if (!upstream.ok || !upstream.body) return fail(502, `OpenAI devolvió HTTP ${upstream.status}.`);

  // Convertimos el SSE de OpenAI ("data: {...}") en texto plano.
  let buffer = "";
  const stream = upstream.body.pipeThrough(new TextDecoderStream()).pipeThrough(
    new TransformStream<string, string>({
      transform(chunk, controller) {
        buffer += chunk;
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          const data = line.replace(/^data:\s*/, "").trim();
          if (!data || data === "[DONE]" || !line.startsWith("data:")) continue;
          try {
            const delta = JSON.parse(data)?.choices?.[0]?.delta?.content;
            if (delta) controller.enqueue(delta);
          } catch {
            /* línea incompleta o keep-alive */
          }
        }
      },
    }),
  );

  return new Response(stream.pipeThrough(new TextEncoderStream()), {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}
