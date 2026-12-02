// Llamadas a los tres modelos. Este módulo SOLO se importa desde rutas del servidor:
// lee las claves de process.env, que nunca llegan al navegador.
import type { ProviderName } from "@/lib/debate-types";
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
      return (process.env.OLLAMA_URL || "http://127.0.0.1:11434").replace(/\/$/, "") + "/api/chat";
    },
    get model() {
      return process.env.OLLAMA_MODEL || "deepseek-r1:8b";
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

/** OpenAI y Mistral comparten el formato "chat completions". */
async function chatCompletion(provider: "openai" | "mistral", messages: ChatMessage[]): Promise<string> {
  const { url, model } = config[provider];
  const key = requireKey(provider);
  const body =
    provider === "openai"
      ? { model, messages, temperature: 0.8, max_completion_tokens: 400 }
      : { model, messages, temperature: 0.8, max_tokens: 400 };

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

/** Comprueba que Ollama responde y que el modelo está descargado (GET /api/tags, 3 s). */
export async function checkOllama(): Promise<void> {
  const tagsUrl = config.ollama.url.replace(/\/api\/chat$/, "/api/tags");
  const origin = new URL(tagsUrl).origin;
  let res: Response;
  try {
    res = await fetch(tagsUrl, { signal: AbortSignal.timeout(3000), cache: "no-store" });
  } catch (err) {
    const name = (err as Error)?.name;
    const cause = (err as { cause?: { code?: string } })?.cause?.code;
    throw new ProviderError(
      "ollama",
      name === "TimeoutError" ? "PROVIDER_TIMEOUT" : "PROVIDER_UNAVAILABLE",
      `Ollama no está disponible en ${origin}${cause ? ` (${cause})` : ""}. ` +
        "Arranca Ollama (app de Ollama u «ollama serve») y vuelve a intentarlo. No se ha llamado a OpenAI ni a Mistral.",
    );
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

/** Llama a DeepSeek en Ollama pidiendo una salida JSON que cumpla `schema` (structured outputs). */
export async function callOllamaJson<T>(messages: ChatMessage[], schema: object): Promise<T> {
  const { url, model } = config.ollama;
  const data = (await postJson(
    "ollama",
    url,
    {},
    {
      model,
      messages,
      stream: false,
      format: schema,
      // deepseek-r1 es un modelo de razonamiento: desactivamos el bloque <think> para que
      // devuelva directamente el JSON (y tarde menos).
      think: false,
      options: { temperature: 0.2, num_ctx: 8192 },
    },
    config.ollamaTimeoutMs,
  )) as { message?: { content?: string } };

  const content = (data.message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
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
