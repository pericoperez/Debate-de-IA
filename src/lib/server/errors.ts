import type { ErrorCode, ProviderName } from "@/lib/debate-types";

/** Error controlado de un proveedor (OpenAI, Mistral u Ollama). */
export class ProviderError extends Error {
  constructor(
    readonly provider: ProviderName,
    readonly code: Exclude<ErrorCode, "INVALID_INPUT">,
    message: string,
    readonly upstreamStatus?: number,
  ) {
    super(message);
    this.name = "ProviderError";
  }

  /** Código HTTP que devuelve nuestro endpoint para este fallo. */
  get httpStatus(): number {
    switch (this.code) {
      case "PROVIDER_TIMEOUT":
        return 504;
      case "PROVIDER_UNAVAILABLE":
      case "PROVIDER_CONFIG":
        return 503;
      default:
        return 502;
    }
  }
}
