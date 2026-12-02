# Mesa de debate IA — OpenAI · Mistral · DeepSeek (Ollama)

Proyecto para **0613 · Desarrollo web en entorno servidor**. Dos modelos con API real (**OpenAI** y **Mistral**) debaten
una pregunta con la personalidad que elige el usuario. Al terminar, el servidor envía el diálogo a **DeepSeek**
(`deepseek-r1:8b`) en local mediante **Ollama**, que actúa de moderadora y devuelve acuerdos, desacuerdos y una cuestión abierta.

Next.js 16 (App Router) + TypeScript, sin dependencias de SDK: las tres integraciones son `fetch` desde el servidor.
Los avatares de cada IA son el Web Component [BoopFace](https://github.com/CX-ArtLab/BoopFace).

**Versión desplegada: https://debate-de-ia.vercel.app** · Resumen del trabajo y cómo retomarlo: [`memory.md`](memory.md)

## Puesta en marcha

```powershell
# 1. Ollama + modelo
winget install Ollama.Ollama          # o https://ollama.com/download
ollama pull deepseek-r1:8b

# 2. Claves (solo servidor)
copy .env.example .env.local          # y rellena OPENAI_API_KEY y MISTRAL_API_KEY

# 3. Arrancar
npm install
npm run dev                           # http://localhost:3000
```

`GET /api/health` muestra si las claves están configuradas (sí/no, nunca su valor) y si Ollama responde y tiene el modelo.

## Arquitectura

```
Navegador ──POST /api/debate──► Servidor Next.js (route handler)
                                  1. valida pregunta y perfiles  ──✗──► 400 (sin llamar a ningún modelo)
                                  2. comprueba Ollama (/api/tags) ──✗──► 503 failedPart: "ollama"
                                  3. OpenAI → Mistral → OpenAI → Mistral   (api.openai.com, api.mistral.ai)
                                  4. diálogo completo → DeepSeek vía Ollama (127.0.0.1:11434/api/chat)
                                  5. JSON { turns[], moderation{} }
```

| Archivo | Responsabilidad |
|---|---|
| `src/app/api/debate/route.ts` | Endpoint. Valida, coordina y convierte los fallos en errores JSON controlados. |
| `src/lib/server/validation.ts` | Rechaza preguntas vacías (o > 500 caracteres), perfiles desconocidos y `rounds` fuera de 1–3. |
| `src/lib/server/debate.ts` | Orden de turnos, construcción del contexto de cada modelo y moderación. |
| `src/lib/server/providers.ts` | Llamadas HTTP a OpenAI, Mistral y Ollama con tiempo de espera y clasificación de errores. |
| `src/lib/server/log.ts` | Registro (consola + `logs/servidor.log`) sin credenciales. |
| `src/lib/personalities.ts` | Catálogo de personalidades (compartido con el navegador para los `<select>`). |
| `src/lib/streamReply.ts`, `src/app/api/openai/route.ts` | Extra «modo navegador» para Vercel (ver más abajo). |

## Contrato de la API

### `POST /api/debate`

```json
{ "question": "¿Debería prohibirse la IA generativa en los exámenes de FP?",
  "profiles": { "openai": "optimista", "mistral": "esceptica" },
  "rounds": 2 }
```

Perfiles válidos: `optimista`, `esceptica`, `pragmatica`, `etica`, `provocadora`. `rounds` es opcional (1–3, por defecto 2).

**200** — cada turno indica quién habla; la síntesis de la moderadora va aparte, en `moderation`:

```json
{
  "requestId": "8cfceee6",
  "question": "…",
  "participants": { "openai": { "model": "gpt-4.1-mini", "profile": "optimista", "profileName": "Optimista tecnológica" }, "mistral": { … } },
  "turns": [
    { "turn": 1, "speaker": "openai",  "model": "gpt-4.1-mini",         "profile": "optimista", "profileName": "…", "text": "…", "durationMs": 2560 },
    { "turn": 2, "speaker": "mistral", "model": "mistral-small-latest", "profile": "esceptica", "profileName": "…", "text": "…", "durationMs": 1499 }
  ],
  "moderation": { "speaker": "moderadora", "provider": "ollama", "model": "deepseek-r1:8b",
                  "agreements": ["…"], "disagreements": ["…"], "openQuestion": "…", "durationMs": 21000 }
}
```

**Errores** — siempre `{ requestId, error: { code, failedPart, stage?, message, details? }, partialTurns? }`:

| Situación | HTTP | `code` | `failedPart` |
|---|---|---|---|
| Pregunta vacía, perfil desconocido, JSON mal formado | 400 | `INVALID_INPUT` | `validacion` |
| Ollama apagado / no alcanzable | 503 | `PROVIDER_UNAVAILABLE` | `ollama` |
| Falta una clave o el modelo de Ollama no está descargado | 503 | `PROVIDER_CONFIG` | proveedor |
| El proveedor no responde a tiempo | 504 | `PROVIDER_TIMEOUT` | proveedor |
| El proveedor responde con error (401, 429, 500…) | 502 | `PROVIDER_HTTP_ERROR` | proveedor |
| Respuesta vacía o JSON inválido de la moderadora | 502 | `PROVIDER_BAD_RESPONSE` | proveedor |

`stage` indica en qué fase falló (`comprobacion`, `debate` o `moderacion`) y `partialTurns` incluye los turnos generados antes del fallo.
Los mensajes de error de los proveedores pasan por un filtro que elimina cualquier texto con forma de clave.

## Cómo llega la personalidad al modelo

1. El navegador envía solo el **identificador** (`"profiles": { "mistral": "pragmatica" }`).
2. El servidor lo valida contra `PERSONALITIES` (un perfil inventado se rechaza con 400).
3. `buildMessages()` (`src/lib/server/debate.ts`) pone las `instructions` de ese perfil en el **mensaje `system`** del modelo,
   junto con las normas del debate y el nombre del perfil rival.
4. El contexto del debate se construye desde el punto de vista de cada modelo: sus intervenciones anteriores van como
   `assistant` y las del rival como `user` («Intervención de «Escéptica crítica»: … Responde a esta intervención»).

El navegador nunca envía el texto del prompt: no puede inyectar instrucciones propias en el `system`.

## Claves y seguridad

- `OPENAI_API_KEY` y `MISTRAL_API_KEY` se leen con `process.env` **solo en el servidor** (`src/lib/server/*`, rutas `/api/*`).
  No llevan el prefijo `NEXT_PUBLIC_`, así que Next.js no las incluye en el JavaScript del navegador.
- `.env.local` está excluido por `.gitignore` (`.env*`). En el repositorio solo está `.env.example`, sin valores.
- El registro guarda proveedor, modelo, turno, estado y tiempo, nunca cabeceras ni claves.

## Pruebas

Con el servidor en marcha (`npm run dev`):

```powershell
powershell -ExecutionPolicy Bypass -File pruebas\ejecutar.ps1
```

Guarda las respuestas en `pruebas/resultados/` y muestra el final de `logs/servidor.log`. Detalle en [`pruebas/README.md`](pruebas/README.md).

---

## Despliegue en Vercel: Ollama a través de un túnel con token

En Vercel, `/api/debate` se ejecuta en los servidores de Vercel, que no pueden ver el `localhost` de este PC. Para que el
**servidor** siga siendo quien envía el diálogo a DeepSeek (como pide el enunciado), Ollama se expone con un túnel:

```
Vercel /api/debate ──HTTPS + Authorization: Bearer <token>──► túnel Cloudflare ──► tunel/ollama-proxy.mjs ──► Ollama :11434
```

- `tunel/ollama-proxy.mjs` exige el token `OLLAMA_PROXY_TOKEN` (401 sin él) y solo permite `GET /api/tags`, `GET /api/version`
  y `POST /api/chat` (403 para el resto: no se pueden borrar ni descargar modelos).
- La moderación se pide **en streaming** (NDJSON) para que el túnel no corte las respuestas lentas (Cloudflare corta a los ~100 s sin datos).
- `/api/health` no publica la URL del túnel.
- Variables en Vercel (Production, marcadas como *sensitive*): `OPENAI_API_KEY`, `MISTRAL_API_KEY`, `OLLAMA_URL` (URL del túnel)
  y `OLLAMA_PROXY_TOKEN`.

**Para que la web funcione, este PC debe estar encendido** con Ollama, el proxy y el túnel abiertos. Después de reiniciar:

```powershell
powershell -ExecutionPolicy Bypass -File tuneliniciar.ps1
```

El script arranca Ollama, el proxy y `cloudflared`. Como el túnel gratuito (*quick tunnel*) cambia de URL cada vez que se
abre, también guarda la nueva URL en Vercel (`OLLAMA_URL`) y vuelve a desplegar. Si el PC está apagado, la web responde con
el error controlado `503 · failedPart: "ollama"`.

## Extra: modo navegador (alternativa sin túnel)

### Por qué falla `/api/...` → `localhost:11434` en Vercel

Una ruta `/api/*` se ejecuta **en el servidor**, y en Vercel ese servidor es una función serverless en un centro de datos
de Vercel. Para ese código, `localhost` es **la propia máquina de Vercel**, donde no hay ningún Ollama, no tu ordenador.
La conexión se rechaza y `/api/debate` responde con `503 · failedPart: "ollama"` (error controlado).

### Solución: que el navegador llame a Ollama

En el navegador, `localhost` **sí** es el ordenador de quien usa la web. `src/lib/streamReply.ts` expone
`streamReply(provider, messages, signal, system?)`, un *async generator* que devuelve texto en streaming:

- `"ollama"` → `fetch` desde el cliente a `NEXT_PUBLIC_OLLAMA_URL/api/chat` (por defecto `http://localhost:11434`,
  modelo `NEXT_PUBLIC_OLLAMA_MODEL`, por defecto `deepseek-r1:8b`), añade el system prompt y lee el **NDJSON**
  (un objeto JSON por línea). Si no puede conectar, lanza un error que dice qué revisar.
- `"openai"` → pasa por `/api/openai` (servidor), porque la API key no puede ir al navegador.

En la interfaz, el panel desplegable **«Modo navegador (para Vercel)»** genera la síntesis con esta función.

### Configurar Ollama para aceptar peticiones de tu web (CORS)

Ollama solo acepta por defecto orígenes locales (`http://localhost:*`, `http://127.0.0.1:*`). Para tu dominio de Vercel:

```powershell
setx OLLAMA_ORIGINS "https://TU-APP.vercel.app,http://localhost:3000"
# Cierra Ollama desde el icono de la bandeja (Quit Ollama) y vuelve a abrirlo para que lea la variable.
```

Comprobación (debe aparecer `Access-Control-Allow-Origin: https://TU-APP.vercel.app`):

```powershell
curl.exe -i -X OPTIONS http://localhost:11434/api/chat `
  -H "Origin: https://TU-APP.vercel.app" -H "Access-Control-Request-Method: POST"
```

Si el origen no está permitido, Ollama responde `403 Forbidden` sin esa cabecera.

### Limitaciones del modo navegador

- **Navegadores:** una página `https://` que llama a `http://localhost` funciona en Chrome/Edge (las versiones
  recientes piden permiso de «acceso a la red local») y en Firefox. Safari y Brave (con los escudos activados) suelen bloquearlo.
- **Quién puede usarla:** solo quien tenga **su propio** Ollama abierto, con el modelo descargado y `OLLAMA_ORIGINS`
  configurado. Cada visitante usa su Ollama, no el tuyo. En un móvil no funciona.
- **Qué queda visible:** la URL y el modelo de Ollama (`NEXT_PUBLIC_*`), los prompts de sistema y todo el diálogo, en
  las herramientas de desarrollador. Las claves de OpenAI y Mistral **no**, porque siguen en el servidor.
- **Alternativa si la app pública debe usar siempre tu Ollama:** exponerlo con un túnel autenticado (Cloudflare Tunnel,
  Tailscale Funnel, ngrok) o un proxy inverso con token delante de Ollama, y poner esa URL en la variable de servidor
  `OLLAMA_URL` de Vercel. Así `/api/debate` funciona igual que en local (tu ordenador debe estar encendido). Otra
  opción es alojar Ollama en un servidor con GPU o usar la API alojada de DeepSeek.
