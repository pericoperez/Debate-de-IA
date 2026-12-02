# Mesa de debate IA — OpenAI · Mistral · DeepSeek (Ollama)

Proyecto para **0613 · Desarrollo web en entorno servidor**. Dos modelos con API real (**OpenAI** y **Mistral**) debaten
una pregunta con la personalidad que elige el usuario. Al terminar, el servidor envía el diálogo a **DeepSeek**
(`deepseek-r1:8b`) en local mediante **Ollama**, que actúa de moderadora y devuelve acuerdos, desacuerdos y una cuestión abierta.

Next.js 16 (App Router) + TypeScript, sin dependencias de SDK: las tres integraciones son `fetch` desde el servidor.
Los avatares de cada IA son el Web Component [BoopFace](https://github.com/CX-ArtLab/BoopFace): **cada modelo decide en cada turno
la expresión de su avatar** (28 estados), y hay una **prueba de los 28 estados** sin llamar a ningún modelo:
botón «Prueba de los 28 estados» bajo el formulario, o directamente https://debate-de-ia.vercel.app/#prueba-28.

**Versión desplegada: https://debate-de-ia.vercel.app** · Resumen del trabajo y cómo retomarlo: [`memory.md`](memory.md)

## Cómo revisarlo en https://debate-de-ia.vercel.app

La moderadora (DeepSeek) se ejecuta con **Ollama**, como pide el enunciado. La web lo busca en dos sitios, por orden:

1. **El Ollama del autor**, a través de un túnel seguro. Funciona cuando su ordenador está encendido. No hay que hacer nada.
2. **El Ollama de tu ordenador**, si el del autor no responde. OpenAI y Mistral siguen debatiendo en el servidor de Vercel
   (las claves no salen de allí) y tu navegador pide la síntesis a tu Ollama. Hace falta, una sola vez:

   ```powershell
   # Windows (PowerShell). En macOS: launchctl setenv OLLAMA_ORIGINS "https://debate-de-ia.vercel.app"
   ollama pull deepseek-r1:8b
   setx OLLAMA_ORIGINS "https://debate-de-ia.vercel.app"
   # Cierra Ollama (icono de la bandeja → Quit Ollama) y vuelve a abrirlo para que lea la variable.
   ```

   Usa Chrome o Edge y, si preguntan si la web puede acceder a la red local o a otros dispositivos, acepta.
   Safari no permite que una web use `localhost`.

Antes de cada debate, la web comprueba cuál de los dos está disponible. **Si no hay ninguno, no llama a OpenAI ni a Mistral**
y explica qué falta. La cabecera de la síntesis indica dónde se generó: «Ollama del servidor» u «Ollama de este ordenador».
También se puede ejecutar todo en local siguiendo la puesta en marcha.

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
{ "question": "¿Debería prohibirse el uso de IA en las pruebas prácticas de programación?",
  "profiles": { "openai": "analitica", "mistral": "esceptica" },
  "rounds": 2 }
```

Perfiles válidos (las 8 personalidades del enunciado de la ampliación):

| id | Nombre | Cómo argumenta |
|---|---|---|
| `analitica` | Analítica | Divide el problema en partes y explica los supuestos de su argumento. |
| `esceptica` | Escéptica | Cuestiona las afirmaciones, pide evidencias y busca contraejemplos. |
| `pragmatica` | Pragmática | Propone soluciones aplicables y explica cómo llevarlas a la práctica. |
| `creativa` | Creativa | Explora alternativas poco habituales y las ilustra con ejemplos. |
| `empatica` | Empática | Examina cómo afectaría cada decisión a las personas implicadas. |
| `estratega` | Estratega | Compara las consecuencias a corto y largo plazo y establece prioridades. |
| `pedagogica` | Pedagógica | Explica las ideas con ejemplos sencillos y preguntas que ayudan a entenderlas. |
| `conciliadora` | Conciliadora | Busca puntos en común y propone acuerdos entre posturas distintas. |

`rounds` es opcional (1–3, por defecto 2; cada ronda son 2 turnos).
`moderation` es opcional: `"servidor"` (por defecto) o `"navegador"`. Con `"navegador"`, el servidor solo hace el debate (no llama
a Ollama) y responde `moderation: null`; la síntesis la genera el navegador (ver «Cómo revisarlo»). Cualquier otro valor da 400.

**200** — cada turno indica quién habla; la síntesis de la moderadora va aparte, en `moderation`:

```json
{
  "requestId": "8cfceee6",
  "question": "…",
  "participants": { "openai": { "model": "gpt-4.1-mini", "profile": "analitica", "profileName": "Analítica" }, "mistral": { … } },
  "turns": [
    { "turn": 1, "modelo": "openai",  "personalidad": "esceptica", "texto": "…", "expresion": "wary",
      "model": "gpt-4.1-mini", "profileName": "Escéptica", "durationMs": 2561 },
    { "turn": 2, "modelo": "mistral", "personalidad": "empatica",  "texto": "…", "expresion": "love",
      "model": "mistral-small-latest", "profileName": "Empática", "durationMs": 1894 }
  ],
  "moderation": { "speaker": "moderadora", "expresion": "ponder", "provider": "ollama", "model": "deepseek-r1:8b",
                  "agreements": ["…"], "disagreements": ["…"], "openQuestion": "…", "durationMs": 30682 }
}
```

**Expresiones de los avatares.** Cada modelo genera `texto` y `expresion`; el servidor añade `modelo` y `personalidad`:
- El prompt de cada personalidad (`src/lib/personalities.ts`, `expressionHint`) y el de la moderadora (`src/lib/moderation.ts`)
  incluyen el catálogo de los 28 estados con cuándo usar cada uno (`src/lib/expressions.ts`).
- OpenAI responde con un esquema JSON estricto (`response_format: json_schema`, con la lista de expresiones); Mistral, en modo JSON;
  DeepSeek, con el `format` de Ollama (el esquema de la síntesis lleva `expresion` con la misma lista).
- **El servidor valida siempre** (`parseIntervention` y `validExpression`): si `expresion` falta o no está en el catálogo,
  conserva el texto y usa `idle`; el valor recibido queda en `expresionRecibida` y en el registro. Si la respuesta no fuera JSON,
  se usa como texto con `idle`.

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
Un error inesperado del propio servidor devuelve 500 `INTERNAL_ERROR` con `failedPart: "servidor"`.

### Modo streaming (lo usa la interfaz)

Si la petición lleva la cabecera `Accept: application/x-ndjson`, el servidor valida y comprueba Ollama igual que antes
(los errores de esas fases siguen siendo un JSON normal con su código HTTP) y después responde con un **NDJSON**: un objeto
JSON por línea, a medida que el debate avanza. Así la interfaz muestra cada intervención en cuanto llega, antes de la síntesis.

```
{"type":"start","requestId":"…","question":"…","participants":{…},"totalTurns":4}
{"type":"turn","turn":{ "turn":1, "modelo":"openai", "texto":"…", "expresion":"wary", … }}
{"type":"turn","turn":{ "turn":2, "modelo":"mistral", "texto":"…", "expresion":"love", … }}
…
{"type":"moderating"}
{"type":"result","result":{ …la misma respuesta 200 de arriba… }}
```

Si algo falla a mitad, la última línea es `{"type":"error","status":502,"requestId":"…","error":{…},"partialTurns":[…]}`.
Sin esa cabecera (por ejemplo con `curl` o con `pruebas/ejecutar.ps1`) la respuesta es el JSON único de siempre.

## Cómo llega la personalidad al modelo

1. El navegador envía solo el **identificador** (`"profiles": { "mistral": "pragmatica" }`).
2. El servidor lo valida contra `PERSONALITIES` (un perfil inventado se rechaza con 400).
3. `buildMessages()` (`src/lib/server/debate.ts`) pone las `instructions` de ese perfil en el **mensaje `system`** del modelo,
   junto con las normas del debate y el nombre del perfil rival.
4. El contexto del debate se construye desde el punto de vista de cada modelo: sus intervenciones anteriores van como
   `assistant` y las del rival como `user` («Intervención de «Escéptica crítica»: … Responde a esta intervención»).

El navegador nunca envía el texto del prompt: no puede inyectar instrucciones propias en el `system`.

## Interfaz

- **Configuración** (panel en relieve): pregunta, dos selectores independientes de personalidad (OpenAI y Mistral) que muestran
  la descripción breve de la elegida, y número de rondas. Debajo de la pregunta, una tecla **«Tab ↹»** indica que Tab escribe la
  pregunta sugerida (también se puede pulsar, para el móvil), y el atajo **Ctrl + Enter** se indica junto al botón «Iniciar debate».
- **Validación en el navegador**: una pregunta vacía o con solo espacios **no genera ninguna petición**; se marca el campo y se explica.
- **Espera y reintento**: el botón se desactiva y muestra «Generando debate…» mientras se genera; las intervenciones aparecen
  una a una antes de la síntesis. Si hay un error, el botón **Reintentar** repite la petición conservando la pregunta y las personalidades.
- **Recorrer el debate** (panel hundido): botones **Anterior / Siguiente**, contador «Turno 2 de 5», filtro **Todos / OpenAI / Mistral**,
  línea de turnos y teclas ← →. Cada intervención indica quién habla y con qué personalidad. La navegación y el filtro usan solo
  los datos ya recibidos (no hacen peticiones). **Reproducir / Pausar** avanza solo al ritmo de lectura y se detiene en el último
  turno o al empezar otro debate. Un debate nuevo reinicia el turno y el filtro.
- **Lectura en voz alta**: al reproducir, cada intervención se lee con la síntesis de voz del navegador (Web Speech API, sin
  claves). Primero se dice quién habla; lo ya leído se subraya y la palabra que suena se resalta. Pasa de turno al acabar de leer,
  y Pausar retoma desde la misma palabra. **Cada bot tiene su propia voz y su tono** (en Windows: OpenAI → Pablo, Mistral → Helena,
  DeepSeek → Laura), y el nombre de la voz se ve en su tarjeta y en cada intervención. «Escuchar la síntesis» la lee con la voz de
  DeepSeek. «Leer en voz alta» quita la voz, y entonces se avanza por tiempo. Lógica en `src/app/useNarrator.ts`.
- **Avatares** (BoopFace, build completa con *skins* y vista 3D). Un estilo común (la serie de *skins* «Gemas») y una identidad
  por modelo: **OpenAI** zafiro azul, cabeza redondeada; **Mistral** rubí rojo, cabeza casi cuadrada y ojos de corte recto;
  **DeepSeek** jade verde, cabeza muy redonda y sin antena, con la etiqueta **«Moderadora»**. Los tres están siempre a la vista
  con su nombre; el que tiene el turno visible se destaca (anillo de su color y el texto **«▶ Habla ahora»**) y hace
  `avatar.play(turno.expresion)` al mostrarse el turno, también con Anterior/Siguiente, la línea de turnos o Reproducir.
  Cada intervención indica la expresión elegida y avisa si el modelo envió una no válida.
- **La conclusión de DeepSeek es el último paso del debate** («C» en la línea de turnos, filtro «DeepSeek»): su avatar hace la
  expresión que eligió y hay un enlace a la **síntesis**, destacada en verde azulado justo debajo: acuerdos, desacuerdos y cuestión abierta.
- **Prueba de los 28 estados** (`src/app/demoDebate.ts`): 28 turnos escritos a mano, uno por expresión, repartidos entre los tres
  avatares. Se cargan en el mismo estado que un debate real, así que usan la misma navegación, reproducción, voz y `play()`. No llama a ningún modelo.
- **Fondo**: manchas de la paleta muy difuminadas que se desplazan despacio (como un vídeo en bucle con desenfoque) y una textura de
  puntos suave. Las tarjetas son opacas, así que la vista va primero a la pregunta y al diálogo. Con movimiento reducido el fondo queda quieto.
- **Movimiento reducido**: los avatares reciben `motion="reduce"` (no mueven la cabeza) y el texto «Habla ahora» y el nombre siguen
  indicando quién habla. **Pantalla estrecha**: los tres avatares se reducen (56 px) y caben en una fila.
- **Diseño neumórfico**: superficies de tonos próximos con sombras suaves (relieve = activo, hundido = seleccionado, plano y gris =
  desactivado), foco de teclado visible (anillo azul), colores por participante (azul OpenAI, rojo Mistral, verde DeepSeek),
  adaptado a pantallas estrechas y a `prefers-reduced-motion`. Se puede completar un debate solo con el teclado.

**Por qué BoopFace se sirve desde `public/vendor/boopface`:** la build completa carga sus *skins* con
`import(new URL(…, import.meta.url))`, que Turbopack no sabe empaquetar. `scripts/copiar-boopface.mjs` (se ejecuta solo antes de
`npm run dev` y `npm run build`, también en Vercel) copia el paquete a `public/vendor/`, y el navegador lo importa como módulo nativo.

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

Guarda las respuestas en `pruebas/resultados/` (0613) y `pruebas/resultados-ampliacion/` (comparación de personalidades) y muestra el
final de `logs/servidor.log`. La interfaz se prueba solo con el teclado con `node pruebas/interfaz-teclado.mjs <carpeta>`, y la lectura en voz alta
(sin sonido y sin llamar a los modelos) con `node pruebas/voz-simulada.mjs <carpeta>`. Los avatares y los 28 estados, con
`node pruebas/avatares-28.mjs <carpeta> [url]`, y la validación de expresiones, con `node pruebas/expresiones.test.mts`.
Detalle en [`pruebas/README.md`](pruebas/README.md).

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

En la interfaz, el panel desplegable **«Modo navegador: generar la síntesis en streaming desde este navegador»** (debajo de la
síntesis) usa esta función. Además, desde el respaldo, si el servidor no llega a Ollama la síntesis principal también se pide desde
el navegador al Ollama de quien usa la web (`checkBrowserOllama` y `moderateInBrowser`, en el mismo módulo; ver «Cómo revisarlo»).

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
