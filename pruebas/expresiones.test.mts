// Prueba de la validación de `expresion` (sin servidor ni llamadas a modelos).
// Uso: node pruebas/expresiones.test.mts  (Node ≥ 23 ejecuta TypeScript directamente)
import { EXPRESSIONS, parseIntervention, validExpression } from "../src/lib/expressions.ts";

let ok = 0, ko = 0;
function check(name: string, cond: boolean, got: unknown) {
  if (cond) ok++; else ko++;
  console.log(`${cond ? "OK   " : "FALLA"} ${name}  -> ${JSON.stringify(got)}`);
}

check("El catálogo tiene 28 estados", EXPRESSIONS.length === 28 && new Set(EXPRESSIONS).size === 28, EXPRESSIONS.length);
let r = parseIntervention('{"texto":"¿Qué evidencias hay?","expresion":"wary"}');
check("Expresión válida", r.texto === "¿Qué evidencias hay?" && r.expresion === "wary" && r.expresionRecibida === undefined, r);
r = parseIntervention('{"texto":"Estoy de acuerdo."}');
check("Falta expresion → idle, conserva el texto", r.texto === "Estoy de acuerdo." && r.expresion === "idle" && r.expresionRecibida === null, r);
r = parseIntervention('{"texto":"Me alegro.","expresion":"happy"}');
check("Valor desconocido → idle, conserva el texto", r.texto === "Me alegro." && r.expresion === "idle" && r.expresionRecibida === "happy", r);
r = parseIntervention('{"texto":"Vale.","expresion":"Wary"}');
check("Mayúsculas no válidas → idle", r.expresion === "idle" && r.expresionRecibida === "Wary", r);
r = parseIntervention('```json\n{"texto":"Con bloque de código","expresion":"think"}\n```');
check("JSON dentro de ```json", r.texto === "Con bloque de código" && r.expresion === "think", r);
r = parseIntervention("Respuesta sin JSON.");
check("Sin JSON → se usa el texto tal cual e idle", r.texto === "Respuesta sin JSON." && r.expresion === "idle" && r.textoSinFormato === true, r);
check("Moderadora: valor válido", validExpression("success").expresion === "success", validExpression("success"));
check("Moderadora: valor desconocido → idle", validExpression(42).expresion === "idle" && validExpression(42).expresionRecibida === "42", validExpression(42));
console.log(`\nResumen: ${ok}/${ok + ko}`);
process.exit(ko ? 1 : 0);
