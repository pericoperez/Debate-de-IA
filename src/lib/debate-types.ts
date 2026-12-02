// Tipos del contrato JSON de POST /api/debate (compartidos entre servidor y navegador).
import type { PersonalityId } from "./personalities";
import type { Expression } from "./expressions";

export type Debater = "openai" | "mistral";
export type ProviderName = Debater | "ollama";

export interface DebateRequest {
  question: string;
  profiles: Record<Debater, PersonalityId>;
  /** Rondas de intercambio (cada ronda = una intervención de cada modelo). 1–3, por defecto 2. */
  rounds?: number;
  /**
   * Quién pide la síntesis a DeepSeek (Ollama). "servidor" (por defecto): el servidor, con el Ollama de este equipo.
   * "navegador": el servidor solo hace el debate y la síntesis la genera el navegador con el Ollama de su ordenador
   * (respaldo para cuando el servidor no llega a Ollama, por ejemplo con este equipo apagado).
   */
  moderation?: ModerationMode;
}

export type ModerationMode = "servidor" | "navegador";

/** Los tres avatares: los dos participantes y DeepSeek, la moderadora. */
export type Participant = Debater | "deepseek";

/**
 * Un turno del debate. `texto` y `expresion` los genera el modelo; `modelo` y `personalidad` los añade el
 * servidor a partir de la configuración (así se sabe siempre qué modelo ha generado cada turno).
 */
export interface Turn {
  turn: number;
  modelo: Participant;
  personalidad: PersonalityId | "moderadora";
  texto: string;
  /** Estado de BoopFace elegido por el modelo, validado en el servidor (si no es válido: "idle"). */
  expresion: Expression;
  /** Solo si el modelo envió una expresión no válida o no la envió (null): el valor recibido. */
  expresionRecibida?: string | null;
  /** Identificador del modelo (por ejemplo, gpt-4.1-mini). */
  model: string;
  profileName: string;
  durationMs: number;
}

export interface Moderation {
  speaker: "moderadora";
  /** Estado de BoopFace elegido por DeepSeek para la conclusión (validado; si no es válido: "idle"). */
  expresion: Expression;
  expresionRecibida?: string | null;
  provider: "ollama";
  model: string;
  /** Dónde se ejecutó Ollama: en el servidor (este equipo) o en el navegador (ordenador de quien usa la web). */
  via?: ModerationMode;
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
  /** null con `moderation: "navegador"`: la síntesis la genera el navegador. */
  moderation: Moderation | null;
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
