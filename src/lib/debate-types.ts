// Tipos del contrato JSON de POST /api/debate (compartidos entre servidor y navegador).
import type { PersonalityId } from "./personalities";

export type Debater = "openai" | "mistral";
export type ProviderName = Debater | "ollama";

export interface DebateRequest {
  question: string;
  profiles: Record<Debater, PersonalityId>;
  /** Rondas de intercambio (cada ronda = una intervención de cada modelo). 1–3, por defecto 2. */
  rounds?: number;
}

export interface Turn {
  turn: number;
  speaker: Debater;
  model: string;
  profile: PersonalityId;
  profileName: string;
  text: string;
  durationMs: number;
}

export interface Moderation {
  speaker: "moderadora";
  provider: "ollama";
  model: string;
  agreements: string[];
  disagreements: string[];
  openQuestion: string;
  durationMs: number;
}

export interface DebateResponse {
  requestId: string;
  question: string;
  participants: Record<Debater, { model: string; profile: PersonalityId; profileName: string }>;
  turns: Turn[];
  moderation: Moderation;
}

/**
 * Eventos de POST /api/debate en modo streaming (cabecera `Accept: application/x-ndjson`):
 * un objeto JSON por línea. Permite mostrar las intervenciones mientras DeepSeek prepara la síntesis.
 * Sin esa cabecera, el endpoint responde con un único DebateResponse (o ErrorResponse) como siempre.
 */
export type DebateStreamEvent =
  | { type: "start"; requestId: string; question: string; participants: DebateResponse["participants"]; totalTurns: number }
  | { type: "turn"; turn: Turn }
  | { type: "moderating" }
  | { type: "result"; result: DebateResponse }
  | ({ type: "error"; status: number } & ErrorResponse);

export type ErrorCode =
  | "INVALID_INPUT"
  | "PROVIDER_CONFIG"
  | "PROVIDER_HTTP_ERROR"
  | "PROVIDER_TIMEOUT"
  | "PROVIDER_UNAVAILABLE"
  | "PROVIDER_BAD_RESPONSE"
  | "INTERNAL_ERROR";

export interface ErrorResponse {
  requestId: string;
  error: {
    code: ErrorCode;
    message: string;
    /** Parte que ha fallado: "validacion", "openai", "mistral", "ollama" o "servidor" (error interno). */
    failedPart: "validacion" | "servidor" | ProviderName;
    stage?: "comprobacion" | "debate" | "moderacion";
    details?: string[];
  };
  /** Turnos que se llegaron a generar antes del fallo (si los hay). */
  partialTurns?: Turn[];
}
