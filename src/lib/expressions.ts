// Catálogo de los 28 estados de BoopFace que pueden usar los modelos, y validación de su respuesta.
// Sin dependencias (lo usan el servidor, el navegador y las pruebas con `node`).

export const EXPRESSIONS = [
  "idle",
  "bored",
  "waiting-spin",
  "waiting-wrap",
  "waiting-wave",
  "input",
  "affirm",
  "success",
  "failure",
  "wary",
  "inspect",
  "observe",
  "think",
  "ponder",
  "bow",
  "angry",
  "refuse",
  "shake",
  "surprise",
  "love",
  "wink",
  "smug",
  "bounce",
  "smug-bounce",
  "dizzy",
  "random",
  "sleep",
  "wake",
] as const;

export type Expression = (typeof EXPRESSIONS)[number];

export const DEFAULT_EXPRESSION: Expression = "idle";

/** Nombre del estado en castellano (tabla del enunciado). */
export const EXPRESSION_LABEL: Record<Expression, string> = {
  idle: "Reposo",
  bored: "Aburrido",
  "waiting-spin": "Espera · giro",
  "waiting-wrap": "Espera · vuelta",
  "waiting-wave": "Espera · ola",
  input: "Escribiendo",
  affirm: "Asentir",
  success: "Éxito",
  failure: "Fallo",
  wary: "Recelo",
  inspect: "Examinar",
  observe: "Observar",
  think: "Pensar",
  ponder: "Cavilar",
  bow: "Reverencia",
  angry: "Enfado",
  refuse: "Negar",
  shake: "Apartar la vista",
  surprise: "Sorpresa",
  love: "Amor",
  wink: "Guiño",
  smug: "Presumido",
  bounce: "Rebote",
  "smug-bounce": "Rebote presumido",
  dizzy: "Mareo",
  random: "Azar",
  sleep: "Dormir",
  wake: "Despertar",
};

/** Cuándo usar cada estado: se incluye en los prompts para que el modelo elija según el contenido de su intervención. */
export const EXPRESSION_GUIDE: Record<Expression, string> = {
  idle: "neutral, sin una emoción marcada",
  bored: "el argumento del otro te parece repetitivo o poco interesante",
  "waiting-spin": "dejas una idea en suspenso a la espera de más datos",
  "waiting-wrap": "recapitulas o das una vuelta a lo dicho antes de continuar",
  "waiting-wave": "tanteas, propones algo con prudencia y esperas la reacción",
  input: "vas a aportar o anotar un dato concreto",
  affirm: "estás de acuerdo o el otro aporta una evidencia convincente",
  success: "llegáis a un acuerdo o tu propuesta resuelve el problema",
  failure: "reconoces un error o que algo no funciona",
  wary: "pones en duda una afirmación o desconfías de ella",
  inspect: "examinas con detalle un dato, un supuesto o un argumento",
  observe: "describes la situación con calma, sin tomar partido todavía",
  think: "reflexionas antes de responder",
  ponder: "sopesas ventajas e inconvenientes",
  bow: "agradeces, concedes un punto con respeto o saludas",
  angry: "algo te parece injusto o inaceptable",
  refuse: "rechazas de plano una propuesta",
  shake: "evitas un punto incómodo o cambias de enfoque",
  surprise: "algo te sorprende o es inesperado",
  love: "algo te entusiasma o te importa mucho (por ejemplo, las personas afectadas)",
  wink: "haces una observación ingeniosa o con complicidad",
  smug: "estás muy seguro de tener razón",
  bounce: "te anima una idea nueva y positiva",
  "smug-bounce": "celebras con orgullo que tu argumento se impone",
  dizzy: "el tema se ha vuelto confuso o hay demasiadas variables",
  random: "propones algo inesperado, creativo o poco habitual",
  sleep: "el debate se estanca o das un tema por cerrado",
  wake: "retomas el debate con energía o algo te hace reaccionar",
};

export function isExpression(value: unknown): value is Expression {
  return typeof value === "string" && (EXPRESSIONS as readonly string[]).includes(value);
}

/** Catálogo para los prompts: «valor: cuándo usarlo», una línea por estado. */
export function expressionCatalogForPrompt(): string {
  return EXPRESSIONS.map((e) => `- ${e}: ${EXPRESSION_GUIDE[e]}`).join("\n");
}

export interface ParsedIntervention {
  texto: string;
  expresion: Expression;
  /** Valor recibido cuando no era válido (null si faltaba). Ausente si era válido. */
  expresionRecibida?: string | null;
  /** true si la respuesta no era un JSON con `texto` y se usó el contenido tal cual. */
  textoSinFormato?: boolean;
}

/**
 * Lee la respuesta del modelo: se espera `{ "texto": "...", "expresion": "..." }`.
 * - Si `expresion` falta o no está en el catálogo: se conserva el texto y se usa `idle`.
 * - Si la respuesta no es JSON (o no trae `texto`), se usa el contenido como texto y `idle`.
 */
export function parseIntervention(content: string): ParsedIntervention {
  const raw = content.trim();
  let data: unknown = null;
  const candidates = [raw, raw.replace(/^```(?:json)?\s*|\s*```$/g, ""), raw.match(/\{[\s\S]*\}/)?.[0] ?? ""];
  for (const c of candidates) {
    try {
      data = JSON.parse(c);
      break;
    } catch {
      // probar el siguiente formato
    }
  }
  const obj = data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
  const texto = obj && typeof obj.texto === "string" && obj.texto.trim() ? obj.texto.trim() : null;
  if (!texto) return { texto: raw, expresion: DEFAULT_EXPRESSION, expresionRecibida: null, textoSinFormato: true };
  const received = obj?.expresion;
  if (isExpression(received)) return { texto, expresion: received };
  return {
    texto,
    expresion: DEFAULT_EXPRESSION,
    expresionRecibida: received === undefined || received === null ? null : String(received),
  };
}

/** Valida la expresión de la moderadora (mismo criterio: si no es válida, `idle`). */
export function validExpression(value: unknown): { expresion: Expression; expresionRecibida?: string | null } {
  if (isExpression(value)) return { expresion: value };
  return { expresion: DEFAULT_EXPRESSION, expresionRecibida: value === undefined || value === null ? null : String(value) };
}
