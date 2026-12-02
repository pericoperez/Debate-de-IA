// Prueba de los 28 estados: un debate de muestra con un turno por expresión, repartidos entre los tres
// avatares (OpenAI, Mistral y DeepSeek, por turnos). Se carga en el mismo estado `turns` que un debate
// real, así que usa exactamente la misma navegación, reproducción, voz y `avatar.play(turno.expresion)`.
// No llama a ningún modelo: los textos están escritos a mano para que encajen con cada expresión.
import type { Participant, Turn } from "@/lib/debate-types";
import { EXPRESSIONS, type Expression } from "@/lib/expressions";

export const DEMO_QUESTION = "Prueba de los 28 estados: ¿debería prohibirse la IA en las pruebas prácticas de programación?";

const TEXTS: Record<Expression, string> = {
  idle: "Abro con una postura neutra: la pregunta no es si la IA es buena o mala, sino qué queremos evaluar en una prueba práctica.",
  bored: "Otra vez el argumento de «depende de qué evaluemos». Lo hemos oído muchas veces y no aporta nada nuevo.",
  "waiting-spin": "Dejo esta cuestión en suspenso hasta que tengamos más información sobre cómo se usa la IA en clase.",
  "waiting-wrap": "Recapitulo antes de seguir: lo que queremos medir es si el alumnado entiende el código que entrega.",
  "waiting-wave": "Propongo algo con prudencia, a ver qué opináis: permitir la IA solo para escribir la documentación.",
  input: "Anoto en el acta lo dicho hasta ahora: medir la comprensión del código y usar la IA solo en la documentación.",
  affirm: "Estoy de acuerdo: limitarla a la documentación es una propuesta razonable.",
  success: "¡Acuerdo! Si el código se escribe sin IA y después se explica en voz alta, mi objeción desaparece.",
  failure: "Reconozco un error en el acta: había atribuido a Mistral una propuesta que era de OpenAI.",
  wary: "Desconfío de esa solución: ¿cómo comprobamos que nadie usa la IA a escondidas?",
  inspect: "Examinemos el supuesto: ¿un examen sin internet mide de verdad cómo se programa hoy en día?",
  observe: "Observo que las dos posturas comparten un objetivo: que la nota refleje lo que cada persona sabe hacer.",
  think: "Déjame pensarlo antes de responder… Quizá el problema no sea la herramienta, sino el formato de la prueba.",
  ponder: "Sopeso ventajas e inconvenientes: prohibirla es fácil de controlar, pero aleja la prueba del trabajo real.",
  bow: "Gracias a ambos por el tono respetuoso. Concedo de nuevo la palabra a OpenAI.",
  angry: "Me parece injusto que se penalice igual a quien copia una solución entera que a quien consulta una duda de sintaxis.",
  refuse: "Rechazo de plano corregir con detectores automáticos: fallan demasiado y acusan a gente inocente.",
  shake: "Apartemos por ahora el tema de los detectores: nos desvía de la pregunta principal.",
  surprise: "¡No esperaba que Mistral aceptara la IA en la documentación! Eso cambia el debate.",
  love: "Lo que de verdad me importa es el alumnado que se bloquea: una prueba justa también tiene que cuidarlo.",
  wink: "Entre nosotros: el mejor detector de IA sigue siendo pedir que cada uno explique su propio código.",
  smug: "Estoy convencido de tener razón: una defensa oral resuelve casi todos los problemas que hemos planteado.",
  bounce: "¡Se me ocurre algo! Una prueba por parejas en la que una persona programa y la otra revisa.",
  "smug-bounce": "Lo celebro con orgullo: la propuesta que puse sobre la mesa ya cuenta con el apoyo de los dos.",
  dizzy: "Me mareo con tantas variables: tiempo, herramientas, detectores, parejas, defensa oral…",
  random: "Idea inesperada: que la propia IA haga de examinadora y pregunte por el código entregado.",
  sleep: "El debate se ha estancado en este punto. Lo doy por cerrado por hoy.",
  wake: "¡Un momento! Retomo el debate: todavía no hemos hablado de quién corrige la defensa oral.",
};

const SPEAKERS: Participant[] = ["openai", "mistral", "deepseek"];
const PROFILE = {
  openai: { personalidad: "analitica", profileName: "Analítica" },
  mistral: { personalidad: "esceptica", profileName: "Escéptica" },
  deepseek: { personalidad: "moderadora", profileName: "Moderadora" },
} as const;

/** Los 28 turnos, en el orden del catálogo: OpenAI, Mistral, DeepSeek, OpenAI… */
export const DEMO_TURNS: Turn[] = EXPRESSIONS.map((expresion, i) => {
  const modelo = SPEAKERS[i % SPEAKERS.length];
  return {
    turn: i + 1,
    modelo,
    ...PROFILE[modelo],
    texto: TEXTS[expresion],
    expresion,
    model: "prueba sin IA",
    durationMs: 0,
  };
});
