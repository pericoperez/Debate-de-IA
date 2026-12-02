// Streaming desde el NAVEGADOR (extra para el despliegue en Vercel, ver README).
//
// - "ollama": el navegador llama directamente a Ollama en el ordenador de quien usa la web
//   (http://localhost:11434/api/chat). En Vercel, el servidor no puede llegar a tu localhost.
// - "openai": pasa por nuestra ruta del servidor /api/openai, porque la API key NO puede ir al navegador.

export interface BrowserMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export type StreamProvider = "ollama" | "openai";

// Variables NEXT_PUBLIC_*: se incrustan en el JS del navegador. Solo URL y modelo, nunca claves.
export const OLLAMA_BROWSER_URL = (process.env.NEXT_PUBLIC_OLLAMA_URL || "http://localhost:11434").replace(/\/$/, "");
export const OLLAMA_BROWSER_MODEL = process.env.NEXT_PUBLIC_OLLAMA_MODEL || "deepseek-r1:8b";

export class OllamaBrowserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OllamaBrowserError";
  }
}

/**
 * Devuelve la respuesta del modelo trozo a trozo.
 * @param system  system prompt de la persona (se añade como primer mensaje).
 */
export async function* streamReply(
  provider: StreamProvider,
  messages: BrowserMessage[],
  signal?: AbortSignal,
  system?: string,
): AsyncGenerator<string> {
  const full: BrowserMessage[] = system ? [{ role: "system", content: system }, ...messages] : messages;
  if (provider === "ollama") yield* streamOllama(full, signal);
  else yield* streamOpenAI(full, signal);
}

async function* streamOllama(messages: BrowserMessage[], signal?: AbortSignal): AsyncGenerator<string> {
  let res: Response;
  try {
    res = await fetch(`${OLLAMA_BROWSER_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: OLLAMA_BROWSER_MODEL, messages, stream: true, think: false }),
      signal,
    });
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    // El navegador no distingue "Ollama apagado" de "bloqueado por CORS": ambos dan TypeError.
    throw new OllamaBrowserError(
      `No se pudo conectar con Ollama en ${OLLAMA_BROWSER_URL} desde el navegador. Revisa: ` +
        "1) que Ollama está abierto en este ordenador; " +
        `2) que OLLAMA_ORIGINS incluye este origen (${typeof window !== "undefined" ? window.location.origin : "tu web"}) y has reiniciado Ollama; ` +
        "3) que tu navegador permite que una web pública acceda a localhost (Chrome/Edge sí, pidiendo permiso; Safari no).",
    );
  }
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => "");
    throw new OllamaBrowserError(
      res.status === 404
        ? `Ollama no tiene el modelo ${OLLAMA_BROWSER_MODEL}. Ejecuta: ollama pull ${OLLAMA_BROWSER_MODEL}`
        : `Ollama devolvió HTTP ${res.status}: ${text.slice(0, 200)}`,
    );
  }

  // Ollama responde en NDJSON: un objeto JSON por línea.
  let insideThink = false;
  for await (const line of readLines(res.body)) {
    const chunk = JSON.parse(line) as { message?: { content?: string }; error?: string; done?: boolean };
    if (chunk.error) throw new OllamaBrowserError(`Ollama: ${chunk.error}`);
    let piece = chunk.message?.content ?? "";
    // Por si el modelo aún emite <think>…</think>, lo ocultamos.
    if (piece.includes("<think>")) insideThink = true;
    if (insideThink) {
      const end = piece.indexOf("</think>");
      if (end === -1) continue;
      insideThink = false;
      piece = piece.slice(end + "</think>".length);
    }
    if (piece) yield piece;
    if (chunk.done) return;
  }
}

async function* streamOpenAI(messages: BrowserMessage[], signal?: AbortSignal): AsyncGenerator<string> {
  const res = await fetch("/api/openai", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages }),
    signal,
  });
  if (!res.ok || !res.body) {
    const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(data?.error?.message ?? `El servidor devolvió HTTP ${res.status}`);
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  while (true) {
    const { value, done } = await reader.read();
    if (done) return;
    if (value) yield value;
  }
}

async function* readLines(body: ReadableStream<BufferSource>): AsyncGenerator<string> {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let nl: number;
    while ((nl = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (line) yield line;
    }
  }
  if (buffer.trim()) yield buffer.trim();
}
