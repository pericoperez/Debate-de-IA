// Copia la build completa de BoopFace (node_modules/boopface) a public/vendor/boopface.
// Motivo: carga las skins con `import(new URL(..., import.meta.url))`, que Turbopack (Next 16) no sabe
// empaquetar. Servida como archivos estáticos, el navegador la carga como módulos ES nativos.
// Se ejecuta solo antes de `npm run dev` y `npm run build` (también en Vercel). La carpeta copiada no se sube a git.
import { cpSync, existsSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(root, "node_modules", "boopface");
const to = join(root, "public", "vendor", "boopface");
if (!existsSync(from)) throw new Error("Falta node_modules/boopface: ejecuta npm install");

rmSync(to, { recursive: true, force: true });
for (const item of ["boopface.js", "src", "LICENSE"]) cpSync(join(from, item), join(to, item), { recursive: true });
const { version } = JSON.parse(readFileSync(join(from, "package.json"), "utf8"));
console.log(`BoopFace ${version} copiado a public/vendor/boopface`);
