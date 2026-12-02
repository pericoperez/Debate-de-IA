# Memoria del proyecto: Mesa de debate IA (0613)

Resumen de lo hecho el **2 de diciembre de 2026**, para retomar el trabajo más adelante.
Este archivo no contiene ninguna clave, ningún token ni la URL del túnel: esos datos solo están en `.env.local` (no se sube) y en Vercel.

---

## 1. Qué es y dónde está

| | |
|---|---|
| **Actividad** | 0613 · Desarrollo web en entorno servidor: mesa de debate con OpenAI, Mistral y DeepSeek (Ollama) |
| **Entrega (link de Vercel)** | https://debate-de-ia.vercel.app |
| **Repositorio** | https://github.com/pericoperez/Debate-de-IA (rama `main`) |
| **Carpeta local** | `D:\Jaume\mesa-debate-ia`. Antes estuvo en el Escritorio, pero se copió aquí y ahora se trabaja solo desde esta ruta |
| **Proyecto en Vercel** | `debate-de-ia`, cuenta `pericoperez`. La carpeta ya está vinculada (`.vercel/`, no se sube a Git) |
| **Documentación** | `README.md` (arquitectura, API, Vercel) y `pruebas/README.md` (pruebas y resultados) |

El proyecto de 0612 no estaba en este ordenador, así que se creó desde cero.

## 2. Qué hace la aplicación

- El usuario escribe una pregunta y elige una personalidad para **OpenAI** (`gpt-4.1-mini`) y otra para **Mistral** (`mistral-small-latest`). También elige el número de rondas, de 1 a 3.
- `POST /api/debate`:
  1. **Valida** la petición **antes** de llamar a ningún modelo. Rechaza con 400 la pregunta vacía, la de más de 500 caracteres, los perfiles desconocidos y un número de rondas fuera de 1–3.
  2. **Comprueba Ollama** (`/api/tags`). Si no está disponible, devuelve 503 sin llamar a OpenAI ni a Mistral, para no gastar llamadas de pago.
  3. OpenAI y Mistral **se turnan**. Cada uno recibe las instrucciones de su personalidad en el mensaje `system`, sus turnos anteriores como `assistant` y los del rival como `user`.
  4. **DeepSeek** (`deepseek-r1:8b`, en Ollama) **modera**. Recibe el diálogo y devuelve un JSON con `acuerdos`, `desacuerdos` y `cuestion_abierta`. Se usa `format` (salida estructurada), `think: false` y streaming.
  5. Responde con un JSON: `{ requestId, question, participants, turns[], moderation{} }`.
- **Errores controlados** con el formato `{ error: { code, failedPart, stage, message }, partialTurns }`:
  - `failedPart`: `validacion`, `openai`, `mistral` u `ollama`;
  - códigos: 400 entrada inválida, 502 error del proveedor, 503 no disponible o mal configurado, 504 tiempo de espera agotado;
  - `stage`: `comprobacion`, `debate` o `moderacion`.
- **Registro** en consola y en `logs/servidor.log`, sin credenciales. Muestra `→ llamada openai/mistral/ollama` con el modelo, el turno, el estado y los milisegundos.
- `GET /api/health`: indica si las claves están configuradas (solo sí o no), si llega a Ollama y si el modelo está instalado. No muestra la URL del túnel.
- **Personalidades** (`src/lib/personalities.ts`): `optimista`, `esceptica`, `pragmatica`, `etica`, `provocadora`.
- **Extra del `prompt-ollama-vercel.md`** («modo navegador»): `src/lib/streamReply.ts` y `/api/openai`. Es un panel desplegable que genera la síntesis desde el navegador. Es opcional y no es lo que se evalúa.

### Archivos clave

| Archivo | Para qué |
|---|---|
| `src/app/api/debate/route.ts` | Endpoint principal |
| `src/lib/server/validation.ts` | Validación |
| `src/lib/server/debate.ts` | Turnos, contexto de cada modelo (`buildMessages`) y moderación |
| `src/lib/server/providers.ts` | Llamadas HTTP a OpenAI, Mistral y Ollama, con su tiempo de espera, el token y los errores |
| `src/lib/server/log.ts` | Registro |
| `src/app/DebateApp.tsx`, `page.module.css`, `globals.css` | Interfaz |
| `src/app/RobotAvatar.tsx`, `src/app/robotLooks.ts` | Robots BoopFace y su aspecto según la personalidad |
| `tunel/ollama-proxy.mjs`, `tunel/iniciar.ps1` | Proxy con token y script para levantar el túnel |
| `pruebas/` | Peticiones de prueba, `ejecutar.ps1` y resultados |

## 3. Entorno instalado en este PC

- Node 25.9, npm 11.12, Git 2.54.
- **Ollama 0.40.19** (instalado con winget) y el modelo **`deepseek-r1:8b`** (5,2 GB). Se ejecuta **100 % en la GPU**; aun así, la moderación tarda entre 35 y 110 s.
- **cloudflared 2026.11.2** (instalado con winget), en `C:\Program Files (x86)\cloudflared\`.
- Git está configurado solo para este proyecto, con el nombre `pericoperez`.

## 4. Variables de entorno (solo los nombres; los valores no se apuntan aquí)

| Variable | Local (`.env.local`) | Vercel (Production, *sensitive*) |
|---|---|---|
| `OPENAI_API_KEY` | ✔ | ✔ |
| `MISTRAL_API_KEY` | ✔ | ✔ |
| `OLLAMA_PROXY_TOKEN` | ✔ (generado aleatoriamente, 43 caracteres) | ✔ (mismo valor) |
| `OLLAMA_URL` | — (en local se usa `http://127.0.0.1:11434`) | ✔ URL del túnel `*.trycloudflare.com`; **cambia en cada reinicio** |
| `VERCEL_OIDC_TOKEN` | lo añadió `vercel link` | — |

Opcionales: `OPENAI_MODEL`, `MISTRAL_MODEL`, `OLLAMA_MODEL`, `PROVIDER_TIMEOUT_MS` (45 s), `OLLAMA_TIMEOUT_MS` (180 s). Hay una plantilla en `.env.example`.

## 5. Despliegue en Vercel (opción elegida: túnel con token)

```
Vercel /api/debate ──HTTPS + Bearer token──► túnel Cloudflare ──► tunel/ollama-proxy.mjs (:11500) ──► Ollama (:11434)
```

- El proxy exige el token: sin él responde 401. Solo deja pasar `GET /api/tags`, `GET /api/version` y `POST /api/chat`; el resto responde 403.
- La moderación se pide **en streaming** porque Cloudflare corta las respuestas que no envían datos en unos 100 s.
- `.vercelignore` impide subir `.env*` y `logs/` al desplegar con la CLI.
- **Requisito: este PC debe estar encendido**, con Ollama, el proxy y `cloudflared` abiertos, también mientras el profesor lo corrige.

### Cómo volver a ponerlo en marcha (después de reiniciar el PC)

```powershell
cd D:\Jaume\mesa-debate-ia
powershell -ExecutionPolicy Bypass -File tunel\iniciar.ps1
```

El script hace lo siguiente:
1. Arranca Ollama si no está en marcha.
2. Arranca el proxy y abre el túnel en ventanas minimizadas, que **no hay que cerrar**.
3. Guarda la nueva URL en Vercel (`OLLAMA_URL`).
4. Vuelve a desplegar y comprueba `/api/health`.

Con `-SinDesplegar` solo levanta el túnel. Para comprobarlo después: https://debate-de-ia.vercel.app/api/health debe mostrar `"reachable": true`.

### Otros comandos útiles

```powershell
npm run dev                                   # app en local: http://localhost:3000
npx vercel deploy --prod --yes                # desplegar a mano
npx vercel inspect <url-del-despliegue> --logs   # ver por qué falla un build
npx vercel env ls production                  # ver las variables (sin valores)
ollama ps                                     # ver si el modelo está cargado (y si usa GPU)
```

## 6. Pruebas del enunciado (todas superadas)

Los resultados están en `pruebas/resultados/` y el registro en `pruebas/resultados/servidor.log`. Detalle en `pruebas/README.md`.

| Prueba | Resultado |
|---|---|
| 1. Debate completo | 200: 4 turnos reales y la síntesis de DeepSeek; el log identifica las 3 llamadas |
| 2. Personalidades | Mistral pasa de `esceptica` a `pragmatica`. La escéptica hace preguntas incómodas; la pragmática da pasos numerados, plazos y costes |
| 3. Entrada inválida | 400 con la pregunta vacía y con el perfil `"pirata"`; `llamadas_a_modelos=0` |
| 4. Ollama no disponible | Con Ollama detenido: 503 `failedPart: "ollama"`. Al reiniciarlo: 200 con el debate completo |

También se probó en **producción (Vercel)**: el debate da 200 en unos 36–39 s, la pregunta vacía da 400 y `/api/health` responde correctamente.

## 7. Diseño de la interfaz (decisiones del usuario)

1. La pregunta aparece **vacía**, con una sugerencia como *placeholder*.
2. Paleta **https://coolors.co/palette/d00000-ffba08-3f88c5-032b43-136f63**:
   - azul marino `#032B43`: cabecera y texto;
   - amarillo `#FFBA08`: botón y destacados;
   - azul `#3F88C5`: OpenAI;
   - rojo `#D00000`: Mistral y errores;
   - verde azulado `#136F63`: DeepSeek.
3. Primero se probó una versión desenfadada, pero el usuario la pidió **más seria**. Por eso **no hay emojis**, los textos son formales («Iniciar debate», «Síntesis de la moderadora», «Acuerdos», «Desacuerdos», «Cuestión abierta») y la tipografía es Space Grotesk para títulos e Inter para el texto.
4. Avatares con **BoopFace** (`boopface@0.9.2`, versión fija; revisado: sin dependencias ni scripts de instalación ni llamadas de red). Se usa la versión `lite`, cargada solo en el navegador.
5. **Robots según la personalidad** (`robotLooks.ts`). El color de la cabeza es el de cada IA; lo que cambia es el aspecto y las expresiones:
   - **Optimista:** cabeza redonda y ojos amarillos; sonríe y da saltitos.
   - **Escéptica:** cabeza cuadrada, ojos rasgados y sin antena; entorna los ojos y desconfía.
   - **Pragmática:** sin antena; asiente y observa.
   - **Filósofa ética:** ojos azul claro; sopesa y piensa.
   - **Abogada del diablo:** ojos oscuros rasgados; sonrisa pícara y guiño.

   Mientras se debate, los robots muestran la animación de espera. La moderadora muestra «éxito» al terminar y, si algo falla, el robot de la parte que ha fallado muestra «fallo».

## 8. Problemas encontrados y cómo se resolvieron

- **Ollama no estaba instalado.** Se instaló con winget y se descargó el modelo.
- **La app de la bandeja de Ollama no levantó el servidor tras reiniciarla.** Hay que usar `ollama serve`; el script ya lo hace.
- **`localhost` en Windows/Node.** Puede resolverse a IPv6, así que se usa `127.0.0.1`.
- **Vercel no puede llegar a `localhost:11434`.** Se resolvió con el túnel de Cloudflare más el proxy con token.
- **El build en Vercel falló dos veces por el mismo despliegue:**
  - Con `cacheComponents: true`, Next 16 intentaba prerenderizar `GET /api/health`. Se resolvió con `await connection()`.
  - Al pasar la URL a `vercel env add` con una tubería de Windows PowerShell, se añadían caracteres invisibles y la URL quedaba inválida. Ahora se pasa desde Node, y el servidor limpia los posibles BOM y espacios.
- **`vercel link` modifica `.env.local`.** Añade `VERCEL_OIDC_TOKEN`, pero conserva las demás claves.
- **PowerShell 5.1 y los `.ps1` con acentos.** Necesitan estar guardados en UTF-8 **con BOM**.

## 9. Pendiente o recomendado

- [ ] **Regenerar las claves de OpenAI y Mistral**, porque se pegaron en el chat. Después, actualizarlas en `.env.local` y en Vercel con `npx vercel env add NOMBRE production --sensitive --force` y volver a desplegar.
- [ ] Activar la verificación en dos pasos en Vercel: https://vercel.com/account/settings/authentication
- [ ] Mantener el PC encendido, con el túnel abierto, hasta que se corrija la entrega. Si se reinicia, ejecutar `tunel\iniciar.ps1`.
- [ ] Opcional: un túnel con nombre fijo (requiere una cuenta de Cloudflare y un dominio), para no tener que actualizar `OLLAMA_URL` en cada reinicio.

## 10. Historial de commits

| Commit | Cambio |
|---|---|
| `be5c2f8` | Proyecto inicial: endpoint, validación, OpenAI, Mistral, DeepSeek, errores y registro |
| `f45cc68` | Pruebas de 0613 ejecutadas, con resultados y registro |
| `c20ace3` | Corrección menor en `pruebas/README.md` |
| `8786251` | Nueva estética con la paleta de colores |
| `8e6af1f` | Estética más sobria: sin emojis, textos formales y nueva tipografía |
| `615adfb` | Despliegue en Vercel con túnel y token, y avatares BoopFace |
| `96ce9ee` | Robots con aspecto y expresiones según la personalidad |
| `f061a88` | Arreglo del despliegue: `/api/health` dinámico y valores de entorno saneados |
| `ac7c049` | `memory.md` con este resumen |
| *(este commit)* | Proyecto movido a `D:\Jaume\mesa-debate-ia`; `iniciar.ps1` reintenta la comprobación final |
