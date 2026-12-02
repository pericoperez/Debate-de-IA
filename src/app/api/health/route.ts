// GET /api/health — estado de las integraciones (sin mostrar nunca el valor de las claves).
import { connection } from "next/server";
import { config, ollamaHeaders } from "@/lib/server/providers";

export async function GET(): Promise<Response> {
  // Estado en vivo: se calcula en cada petición, nunca al compilar (cacheComponents está activado).
  await connection();
  const tagsUrl = config.ollama.url.replace(/\/api\/chat$/, "/api/tags");
  const local = ["127.0.0.1", "localhost"].includes(new URL(tagsUrl).hostname);
  const wanted = config.ollama.model.includes(":") ? config.ollama.model : `${config.ollama.model}:latest`;

  let ollama: { reachable: boolean; status?: number; modelInstalled?: boolean; error?: string };
  try {
    const res = await fetch(tagsUrl, { headers: ollamaHeaders(), signal: AbortSignal.timeout(8000), cache: "no-store" });
    const data = (await res.json().catch(() => ({}))) as { models?: { name: string }[] };
    ollama = { reachable: res.ok, status: res.status, modelInstalled: !!data.models?.some((m) => m.name === wanted) };
  } catch (err) {
    ollama = { reachable: false, error: (err as { cause?: { code?: string } })?.cause?.code ?? (err as Error).name };
  }

  return Response.json({
    openai: { keyConfigured: !!process.env.OPENAI_API_KEY, model: config.openai.model },
    mistral: { keyConfigured: !!process.env.MISTRAL_API_KEY, model: config.mistral.model },
    ollama: {
      // La URL del túnel no se publica: solo se indica si es local o remota.
      via: local ? new URL(tagsUrl).origin : "túnel (URL privada)",
      tokenConfigured: !!config.ollama.token,
      model: config.ollama.model,
      ...ollama,
    },
  });
}
