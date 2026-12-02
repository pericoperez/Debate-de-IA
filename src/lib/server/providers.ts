// Llamadas a los tres modelos. Este módulo SOLO se importa desde rutas del servidor:
// lee las claves de process.env, que nunca llegan al navegador.
import type { ProviderName } from "@/lib/debate-types";
import { EXPRESSIONS } from "@/lib/expressions";
import { ProviderError } from "./errors";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ProviderInfo {
  provider: ProviderName;
  model: string;
  url: string;
}

const num = (value: string | undefined, fallback: number) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

export const config = {
  openai: {
    url: "https://api.openai.com/v1/chat/completions",
    get model() {
      return process.env.OPENAI_MODEL || "gpt-4.1-mini";
    },
  },
  mistral: {
    url: "https://api.mistral.ai/v1/chat/completions",
    get model() {
      return process.env.MISTRAL_MODEL || "mistral-small-latest";
    },
  },
  ollama: {
    // 127.0.0.1 en lugar de "localhost": en Windows Node puede resolver localhost a ::1 (IPv6)
    // y Ollama escucha por defecto solo en IPv4.
    get url() {
      // trim + quitar BOM: un valor enviado por una tubería de Windows puede traer caracteres invisibles.
      const base = (process.env.OLLAMA_URL || "").replace(/^﻿/, "").trim() || "http://127.0.0.1:11434";
      return base.replace(/\/$/, "") + "/api/chat";
    },
    get model() {
      return process.env.OLLAMA_MODEL || "deepseek-r1:8b";
    },
    /** Token del proxy (tunel/ollama-proxy.mjs) cuando Ollama se usa a través de un túnel. */
    get token() {
      return (process.env.OLLAMA_PROXY_TOKEN || "").replace(/^﻿/, "").trim();
    },
  },
  get timeoutMs() {
    return num(process.env.PROVIDER_TIMEOUT_MS, 45_000);
  },
  get ollamaTimeoutMs() {
    return num(process.env.OLLAMA_TIMEOUT_MS, 180_000);
  },
};

const LABEL: Record<ProviderName, string> = { openai: "OpenAI", mistral: "Mistral", ollama: "Ollama (DeepSeek)" };

/** Elimina cualquier cosa con forma de clave antes de que un mensaje de error salga del servidor. */
function redact(text: string): string {
  return text.replace(/\b(sk-[\w-]{8,}|mstrl_[\w-]{8,}|Bearer\s+\S+)/g, "[credencial oculta]");
}

async function postJson(
  provider: ProviderName,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  timeoutMs: number,
): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch (err) {
    const name = (err as Error)?.name;
    if (name === "TimeoutError" || name === "AbortError") {
      throw new ProviderError(
        provider,
        "PROVIDER_TIMEOUT",
        `${LABEL[provider]} no respondió en ${Math.round(timeoutMs / 1000)} s (tiempo de espera agotado).`,
      );
    }
    const cause = (err as { cause?: { code?: string } })?.cause?.code;
    throw new ProviderError(
      provider,
      "PROVIDER_UNAVAILABLE",
      provider === "ollama"
        ? `No se pudo conectar con Ollama en ${new URL(url).origin}${cause ? ` (${cause})` : ""}. ` +
            "Comprueba que Ollama está en marcha (ollama serve o la app de Ollama) y que OLLAMA_URL es correcta."
        : `No se pudo conectar con ${LABEL[provider]}${cause ? ` (${cause})` : ""}. Revisa la conexión a Internet.`,
    );
  }

  const raw = await res.text();
  if (!res.ok) {
    let detail = raw;
    try {
      const parsed = JSON.parse(raw);
      detail = parsed?.error?.message ?? parsed?.error ?? parsed?.message ?? raw;
      if (typeof detail !== "string") detail = JSON.stringify(detail);
    } catch {
      /* cuerpo no JSON: usamos el texto tal cual */
    }
    detail = redact(String(detail)).slice(0, 300);
    if (provider === "ollama" && res.status === 404) {
      detail += ` — ¿Has descargado el modelo? Ejecuta: ollama pull ${config.ollama.model}`;
    }
    const hint = res.status === 401 ? " Revisa la clave en las variables de entorno del servidor." : "";
    throw new ProviderError(
      provider,
      "PROVIDER_HTTP_ERROR",
      `${LABEL[provider]} devolvió HTTP ${res.status}: ${detail}.${hint}`,
      res.status,
    );
  }

  try {
    return JSON.parse(raw);
  } catch {
    throw new ProviderError(provider, "PROVIDER_BAD_RESPONSE", `${LABEL[provider]} devolvió una respuesta que no es JSON.`);
  }
}

function requireKey(provider: "openai" | "mistral"): string {
  const key = provider === "openai" ? process.env.OPENAI_API_KEY : process.env.MISTRAL_API_KEY;
  if (!key) {
    const envName = provider === "openai" ? "OPENAI_API_KEY" : "MISTRAL_API_KEY";
    throw new ProviderError(provider, "PROVIDER_CONFIG", `Falta la variable de entorno ${envName} en el servidor.`);
  }
  return key;
}

/**
 * Salida estructurada de cada intervención: { texto, expresion }. OpenAI admite un esquema estricto con
 * la lista de expresiones; Mistral, modo JSON. En ambos casos el servidor vuelve a validar la expresión.
 */
const INTERVENTION_SCHEMA = {
  name: "intervencion",
  strict: true,
  schema: {
    type: "object",
    properties: { texto: { type: "string" }, expresion: { type: "string", enum: [...EXPRESSIONS] } },
    required: ["texto", "expresion"],
    additionalProperties: false,
  },
};

/** OpenAI y Mistral comparten el formato "chat completions". Devuelve el contenido (JSON en texto). */
async function chatCompletion(provider: "openai" | "mistral", messages: ChatMessage[]): Promise<string> {
  const { url, model } = config[provider];
  const key = requireKey(provider);
  const body =
    provider === "openai"
      ? {
          model,
          messages,
          temperature: 0.8,
          max_completion_tokens: 500,
          response_format: { type: "json_schema", json_schema: INTERVENTION_SCHEMA },
        }
      : { model, messages, temperature: 0.8, max_tokens: 500, response_format: { type: "json_object" } };

  const data = (await postJson(provider, url, { Authorization: `Bearer ${key}` }, body, config.timeoutMs)) as {
    choices?: { message?: { content?: string } }[];
  };
  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) {
    throw new ProviderError(provider, "PROVIDER_BAD_RESPONSE", `${LABEL[provider]} devolvió una respuesta vacía.`);
  }
  return text;
}

export const callOpenAI = (messages: ChatMessage[]) => chatCompletion("openai", messages);
export const callMistral = (messages: ChatMessage[]) => chatCompletion("mistral", messages);

// ---------------------------------------------------------------------------
// Ollama (DeepSeek). En local se llama directamente a 127.0.0.1:11434. Desplegado en Vercel,
// OLLAMA_URL apunta a un túnel (Cloudflare) y cada petición lleva el token del proxy.
// ---------------------------------------------------------------------------

/** Cabeceras para Ollama: el token del proxy si está configurado (nunca se registra). */
export function ollamaHeaders(): Record<string, string> {
  return config.ollama.token ? { Authorization: `Bearer ${config.ollama.token}` } : {};
}

const UNAVAILABLE_HINT =
  "Comprueba que Ollama está en marcha (app de Ollama u «ollama serve») y, si se usa a través del túnel, " +
  "que el proxy y cloudflared siguen abiertos en el ordenador que lo aloja.";

function ollamaNetworkError(err: unknown, origin: string, timeoutMs: number): ProviderError {
  const name = (err as Error)?.name;
  if (name === "TimeoutError" || name === "AbortError") {
    return new ProviderError(
      "ollama",
      "PROVIDER_TIMEOUT",
      `Ollama no respondió en ${Math.round(timeoutMs / 1000)} s (tiempo de espera agotado).`,
    );
  }
  const cause = (err as { cause?: { code?: string } })?.cause?.code;
  return new ProviderError(
    "ollama",
    "PROVIDER_UNAVAILABLE",
    `No se pudo conectar con Ollama en ${origin}${cause ? ` (${cause})` : ""}. ${UNAVAILABLE_HINT}`,
  );
}

function ollamaStatusError(status: number, origin: string, body: string): ProviderError {
  if (status === 401 || status === 403) {
    return new ProviderError(
      "ollama",
      "PROVIDER_CONFIG",
      `El proxy de Ollama rechazó la petición (HTTP ${status}). Revisa OLLAMA_PROXY_TOKEN en el servidor.`,
      status,
    );
  }
  if (status === 404) {
    return new ProviderError(
      "ollama",
      "PROVIDER_CONFIG",
      `Ollama no tiene el modelo ${config.ollama.model}. Ejecuta: ollama pull ${config.ollama.model}`,
      status,
    );
  }
  // 502/503/530…: el túnel o el proxy responden pero Ollama (o el propio proxy) no está detrás.
  if (status >= 500) {
    return new ProviderError(
      "ollama",
      "PROVIDER_UNAVAILABLE",
      `Ollama no está disponible en ${origin} (HTTP ${status}). ${UNAVAILABLE_HINT}`,
      status,
    );
  }
  return new ProviderError(
    "ollama",
    "PROVIDER_HTTP_ERROR",
    `Ollama devolvió HTTP ${status}: ${redact(body).slice(0, 200)}`,
    status,
  );
}

/** Comprueba que Ollama responde y que el modelo está descargado (GET /api/tags). */
export async function checkOllama(): Promise<void> {
  const tagsUrl = config.ollama.url.replace(/\/api\/chat$/, "/api/tags");
  const origin = new URL(tagsUrl).origin;
  const timeoutMs = 8000;
  let res: Response;
  try {
    res = await fetch(tagsUrl, { headers: ollamaHeaders(), signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
  } catch (err) {
    const e = ollamaNetworkError(err, origin, timeoutMs);
    throw new ProviderError("ollama", e.code, `${e.message} No se ha llamado a OpenAI ni a Mistral.`);
  }
  if (!res.ok) {
    const e = ollamaStatusError(res.status, origin, await res.text().catch(() => ""));
    throw new ProviderError("ollama", e.code, `${e.message} No se ha llamado a OpenAI ni a Mistral.`, res.status);
  }
  const data = (await res.json().catch(() => ({}))) as { models?: { name: string }[] };
  const wanted = config.ollama.model.includes(":") ? config.ollama.model : `${config.ollama.model}:latest`;
  if (!data.models?.some((m) => m.name === wanted)) {
    throw new ProviderError(
      "ollama",
      "PROVIDER_CONFIG",
      `Ollama está en marcha pero no tiene el modelo ${config.ollama.model}. Ejecuta: ollama pull ${config.ollama.model}`,
    );
  }
}

async function* ndjsonLines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (line) yield line;
    }
  }
  if (buffer.trim()) yield buffer.trim();
}

/**
 * Llama a DeepSeek en Ollama pidiendo una salida JSON que cumpla `schema` (structured outputs).
 * Usa streaming (NDJSON): los datos empiezan a llegar enseguida, de modo que un túnel o proxy con
 * límite de espera (Cloudflare corta a los ~100 s sin respuesta) no interrumpe una moderación lenta.
 */
export async function callOllamaJson<T>(messages: ChatMessage[], schema: object): Promise<T> {
  const { url, model } = config.ollama;
  const origin = new URL(url).origin;
  const timeoutMs = config.ollamaTimeoutMs;

  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...ollamaHeaders() },
      body: JSON.stringify({
        model,
        messages,
        stream: true,
        format: schema,
        // deepseek-r1 es un modelo de razonamiento: desactivamos el bloque <think> para que
        // devuelva directamente el JSON (y tarde menos).
        think: false,
        // num_predict: tope de tokens (una síntesis normal ocupa ~600). Si el modelo se desboca, falla rápido en lugar de agotar el tiempo.
        options: { temperature: 0.2, num_ctx: 8192, num_predict: 1500 },
      }),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch (err) {
    throw ollamaNetworkError(err, origin, timeoutMs);
  }
  if (!res.ok || !res.body) {
    throw ollamaStatusError(res.status, origin, await res.text().catch(() => ""));
  }

  let content = "";
  try {
    for await (const line of ndjsonLines(res.body)) {
      const chunk = JSON.parse(line) as { message?: { content?: string }; error?: string; done?: boolean };
      if (chunk.error) throw new ProviderError("ollama", "PROVIDER_BAD_RESPONSE", `Ollama: ${redact(chunk.error)}`);
      content += chunk.message?.content ?? "";
      if (chunk.done) break;
    }
  } catch (err) {
    if (err instanceof ProviderError) throw err;
    if (err instanceof SyntaxError) {
      throw new ProviderError("ollama", "PROVIDER_BAD_RESPONSE", "Ollama devolvió una línea que no es JSON.");
    }
    const e = ollamaNetworkError(err, origin, timeoutMs);
    throw new ProviderError("ollama", e.code, `Se cortó la respuesta de Ollama a mitad: ${e.message}`);
  }

  content = content.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  try {
    return JSON.parse(content) as T;
  } catch {
    throw new ProviderError(
      "ollama",
      "PROVIDER_BAD_RESPONSE",
      "DeepSeek no devolvió un JSON válido con la síntesis de la moderadora.",
    );
  }
}
