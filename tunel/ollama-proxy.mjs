// Proxy con token delante de Ollama, para exponerlo por un túnel sin dejarlo abierto a cualquiera.
//
//   Vercel (/api/debate) ──HTTPS + "Authorization: Bearer <token>"──► túnel Cloudflare ──► este proxy ──► Ollama
//
// - Exige el token en OLLAMA_PROXY_TOKEN (variable de entorno o .env.local).
// - Solo deja pasar GET /api/tags, GET /api/version y POST /api/chat (no permite borrar ni descargar modelos).
// - Reenvía la respuesta en streaming, sin almacenarla.
//
// Uso: node tunel/ollama-proxy.mjs     (puerto 11500; OLLAMA_PROXY_PORT para cambiarlo)
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { timingSafeEqual } from "node:crypto";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function readEnvLocal(name) {
  try {
    const line = fs
      .readFileSync(path.join(root, ".env.local"), "utf8")
      .split(/\r?\n/)
      .find((l) => l.startsWith(`${name}=`));
    return line?.slice(name.length + 1).trim();
  } catch {
    return undefined;
  }
}

const TOKEN = process.env.OLLAMA_PROXY_TOKEN || readEnvLocal("OLLAMA_PROXY_TOKEN");
const PORT = Number(process.env.OLLAMA_PROXY_PORT || 11500);
const TARGET = new URL(process.env.OLLAMA_TARGET || "http://127.0.0.1:11434");
const ALLOWED = new Set(["GET /api/tags", "GET /api/version", "POST /api/chat"]);

if (!TOKEN || TOKEN.length < 24) {
  console.error("Falta OLLAMA_PROXY_TOKEN (mínimo 24 caracteres) en el entorno o en .env.local.");
  process.exit(1);
}

const expected = Buffer.from(`Bearer ${TOKEN}`);
const authorized = (header = "") => {
  const got = Buffer.from(header);
  return got.length === expected.length && timingSafeEqual(got, expected);
};

const time = () => new Date().toISOString();

http
  .createServer((req, res) => {
    const route = `${req.method} ${(req.url || "").split("?")[0]}`;
    const deny = (status, message) => {
      console.log(`${time()} ✗ ${status} ${route}`);
      res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify({ error: message }));
    };

    if (!authorized(req.headers.authorization)) return deny(401, "unauthorized");
    if (!ALLOWED.has(route)) return deny(403, "forbidden");

    const started = Date.now();
    const upstream = http.request(
      {
        hostname: TARGET.hostname,
        port: TARGET.port,
        path: req.url,
        method: req.method,
        // No reenviamos el token a Ollama.
        headers: { "content-type": req.headers["content-type"] || "application/json" },
      },
      (up) => {
        res.writeHead(up.statusCode || 502, { "Content-Type": up.headers["content-type"] || "application/json" });
        up.pipe(res);
        up.on("end", () => console.log(`${time()} ✓ ${up.statusCode} ${route} ${Date.now() - started}ms`));
      },
    );
    upstream.on("error", (err) => {
      console.log(`${time()} ✗ Ollama no disponible (${err.code})`);
      if (!res.headersSent) {
        res.writeHead(503, { "Content-Type": "application/json" });
      }
      res.end(JSON.stringify({ error: `ollama unavailable (${err.code})` }));
    });
    req.pipe(upstream);
  })
  .listen(PORT, "127.0.0.1", () => {
    console.log(`${time()} Proxy de Ollama en http://127.0.0.1:${PORT} → ${TARGET.origin} (token requerido)`);
  });
