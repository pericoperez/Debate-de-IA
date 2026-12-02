// GET /api/health — estado de las integraciones (sin mostrar nunca el valor de las claves).
import { config } from "@/lib/server/providers";

export async function GET(): Promise<Response> {
  const tagsUrl = config.ollama.url.replace(/\/api\/chat$/, "/api/tags");
  let ollama: { reachable: boolean; modelInstalled?: boolean; error?: string };
  try {
    const res = await fetch(tagsUrl, { signal: AbortSignal.timeout(3000), cache: "no-store" });
    const data = (await res.json()) as { models?: { name: string }[] };
    ollama = { reachable: res.ok, modelInstalled: !!data.models?.some((m) => m.name === (config.ollama.model.includes(":") ? config.ollama.model : `${config.ollama.model}:latest`)) };
  } catch (err) {
    ollama = { reachable: false, error: (err as { cause?: { code?: string } })?.cause?.code ?? (err as Error).name };
  }

  return Response.json({
    openai: { keyConfigured: !!process.env.OPENAI_API_KEY, model: config.openai.model },
    mistral: { keyConfigured: !!process.env.MISTRAL_API_KEY, model: config.mistral.model },
    ollama: { url: new URL(tagsUrl).origin, model: config.ollama.model, ...ollama },
  });
}
