// Registro del servidor: una línea por evento, en consola y en logs/servidor.log.
// Nunca recibe ni imprime credenciales: solo proveedor, modelo, estado y tiempos.
import fs from "node:fs";
import path from "node:path";

const LOG_DIR = path.join(process.cwd(), "logs");
const LOG_FILE = path.join(LOG_DIR, "servidor.log");

type Fields = Record<string, string | number | boolean | undefined>;

function format(fields: Fields): string {
  return Object.entries(fields)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}=${typeof v === "string" && /\s/.test(v) ? JSON.stringify(v) : v}`)
    .join(" ");
}

export function log(requestId: string, event: string, fields: Fields = {}): void {
  const line = `${new Date().toISOString()} [debate ${requestId}] ${event.padEnd(22)} ${format(fields)}`.trimEnd();
  console.log(line);
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    fs.appendFileSync(LOG_FILE, line + "\n");
  } catch {
    // En plataformas con sistema de ficheros de solo lectura (p. ej. Vercel) basta con la consola.
  }
}
