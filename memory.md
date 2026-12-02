# Memoria del proyecto: Mesa de debate IA (0613)

Resumen de lo hecho el **2 de diciembre de 2026**, para retomar el trabajo más adelante.

> ## Regla obligatoria: todo cambio se apunta aquí
> **Cada cambio que se haga en el proyecto (código, diseño, pruebas, despliegue, variables de entorno, decisiones del usuario) se tiene que apuntar en este `memory.md`** en el mismo momento en que se hace:
> 1. Añadir una línea en la sección **11. Registro de cambios** (fecha, qué se cambió, archivos y por qué).
> 2. Actualizar la sección afectada (funcionalidad, diseño, pruebas, pendientes…) para que el resumen siga siendo correcto.
> 3. Si se hace commit, anotarlo en la sección **10. Historial de commits**.
>
> No se sube nada a GitHub ni se despliega en Vercel sin la orden expresa del usuario después de revisarlo.

> **¿Has reiniciado o apagado el PC?** Para que el link de Vercel vuelva a usar el Ollama de este equipo, sigue la sección
> **5. Despliegue en Vercel → «Cómo volver a ponerlo en marcha»** (en resumen: `git status` limpio y `tunel\iniciar.ps1`).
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
- **Personalidades** (`src/lib/personalities.ts`): desde la ampliación son las 8 del enunciado: `analitica`, `esceptica`, `pragmatica`,
  `creativa`, `empatica`, `estratega`, `pedagogica`, `conciliadora` (en 0613 eran `optimista`, `esceptica`, `pragmatica`, `etica`, `provocadora`).
- **Modo streaming** (ampliación): con `Accept: application/x-ndjson`, `/api/debate` envía un JSON por línea (`start`, `turn`…, `moderating`,
  `result` o `error`), así la interfaz muestra cada turno al llegar. Sin esa cabecera responde el JSON único de siempre (curl, pruebas).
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

## 2b. Ampliación (8 personalidades, debate recorrible y diseño neumórfico), 2 de diciembre de 2026

Enunciado:
1. Elegir cómo argumenta cada participante: selectores independientes, al menos 6 de las 8 personalidades y una descripción breve. Se envía el id y la API aplica sus instrucciones.
2. Hacer el debate recorrible: validación, espera, reintento, Anterior/Siguiente, «Turno 2 de 5», filtro, síntesis destacada, reinicio y, de forma opcional, Reproducir/Pausar.
3. Diseño neumórfico accesible: foco visible, botones activos distintos de los desactivados, pantalla estrecha y poder completar un debate solo con el teclado.

Entrega: el link de Vercel, con las Environment Variables configuradas.

Qué se hizo (todo en `D:\Jaume\mesa-debate-ia`):

| Parte | Cambio | Archivos |
|---|---|---|
| Personalidades | Las 8 del enunciado. `summary` es el texto del enunciado y se muestra bajo el selector; `instructions` va al `system` | `src/lib/personalities.ts` |
| Robots | Aspecto y expresiones para las 8 (ver sección 7) | `src/app/robotLooks.ts` |
| Servidor | `runDebate` acepta *hooks* (`onTurn`, `onModerating`). Se exportan `precheckOllama` y `participantsOf`. Un error inesperado da 500 `INTERNAL_ERROR` con `failedPart: "servidor"` | `src/lib/server/debate.ts`, `src/lib/debate-types.ts` |
| Endpoint | Modo NDJSON con `Accept: application/x-ndjson`. La validación y la comprobación de Ollama siguen respondiendo JSON con su código HTTP | `src/app/api/debate/route.ts` |
| Interfaz | Reescrita. Validación sin petición, botón desactivado mientras genera, reintento que conserva la pregunta y las personalidades, y turnos en streaming. Navegación: Anterior/Siguiente (con `aria-disabled` para no perder el foco), contador, filtro Todos/OpenAI/Mistral, línea de turnos y teclas ← →. Reproducir/Pausar avanza al ritmo de lectura (4–12 s por turno) y se detiene en el último turno, al empezar otro debate o al cambiar el filtro. Un debate nuevo reinicia el turno y el filtro. La *cursiva* y la **negrita** de los modelos se muestran como énfasis | `src/app/DebateApp.tsx` |
| Diseño | Neumórfico: fondo `#e3e9ef` y sombras `--raised`/`--inset`. La configuración va en relieve, las intervenciones en un panel hundido y la síntesis en verde azulado. Estados: activo en relieve; seleccionado hundido y en azul; desactivado plano, gris y con cursor `not-allowed`. Foco: anillo azul `#1f6fb2`. El textarea crece con el texto (`field-sizing`), una sola columna por debajo de 600 px y respeta `prefers-reduced-motion` | `src/app/globals.css`, `src/app/page.module.css` |
| Lectura en voz alta | Al pulsar Reproducir, cada turno se lee con la **síntesis de voz del navegador** (Web Speech API, sin claves ni servicios externos). Primero dice quién habla («OpenAI, Analítica.») y después la intervención; lo ya leído queda **subrayado** en amarillo y la palabra que suena, **resaltada**. Pasa de turno al terminar de leer y Pausar retoma desde la misma palabra. **Cada bot tiene su voz**: OpenAI → Pablo, Mistral → Helena y DeepSeek → Laura (voces de Windows), cada una con un tono propio; si faltan voces, se repiten con tonos muy distintos. El nombre de la voz se ve en la tarjeta de cada bot, en cada intervención y en la síntesis. El botón «Escuchar la síntesis» lee la síntesis con la voz de DeepSeek y el mismo resaltado. El botón «Leer en voz alta» permite quitar la voz (entonces avanza por tiempo, como antes). Si la voz no arranca en 5 s, sigue sin voz y lo avisa | `src/app/useNarrator.ts`, `DebateApp.tsx`, `page.module.css` |
| Pruebas | Los JSON de las pruebas 1–3 usan los nuevos ids. Prueba 4: la misma pregunta cambiando Mistral de `esceptica` a `empatica`. Script de la interfaz solo con teclado y capturas | `pruebas/*` |
| Documentación | README (perfiles, NDJSON, interfaz), `pruebas/README.md` y este archivo | |

Resultados: ver la sección 6. Estado: **revisado por el usuario, subido a GitHub y desplegado en Vercel (2 de diciembre de 2026)**. El despliegue lo lanzó el propio push (ver sección 5).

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
- **Respaldo si este PC está apagado** (añadido el 2 de diciembre de 2026). Antes de cada debate, el navegador mira `/api/health`:
  - si el servidor llega a Ollama, la síntesis la hace el servidor, como siempre;
  - si no, comprueba `http://localhost:11434` en el ordenador de quien usa la web (`checkBrowserOllama`) y, si está disponible, envía `moderation: "navegador"`. El servidor solo hace el debate y el navegador pide la síntesis a ese Ollama (`moderateInBrowser`), con las mismas instrucciones (`src/lib/moderation.ts`);
  - si no hay ninguno, muestra un error con los pasos para instalarlo **sin llamar a OpenAI ni a Mistral**.

  Quien revise necesita Ollama con `deepseek-r1:8b`, `OLLAMA_ORIGINS=https://debate-de-ia.vercel.app` y Chrome o Edge (instrucciones en el README, «Cómo revisarlo»). **Probado en Vercel el 2 de diciembre de 2026**, haciendo de profesor desde este equipo:
  - Se paró el proxy para que Vercel no llegara a Ollama (`/api/health` → `reachable: false`, 502).
  - Se arrancó Ollama con `OLLAMA_ORIGINS=https://debate-de-ia.vercel.app`, solo para ese proceso.
  - Se abrió el link en Chrome 158: debate de 1 ronda y síntesis generada en el navegador en 33 s, con la cabecera «Ollama de este ordenador».
  - **Chrome pide permiso** para que una web pública acceda a `localhost` (red local o *loopback*, desde Chrome 142). Si se deniega, sale el error de la moderadora en 1 s, sin gastar nada.
  - En las pruebas automáticas hay que conceder `localNetworkAccess`, `loopbackNetwork` y `localNetwork` en **una sola** llamada a `Browser.grantPermissions`, porque cada llamada sustituye a la anterior.
  - Después se volvió a arrancar el proxy (`reachable: true`).
- **Cada push a `main` en GitHub despliega en producción automáticamente**: el proyecto de Vercel está conectado al repositorio. Por eso, hacer push equivale a publicar en el link de entrega. **Pero no siempre se dispara**: el push de `37ab57b` no generó ningún despliegue. Después de cada push hay que comprobar `npx vercel ls` y, si no aparece uno nuevo, desplegar a mano con `npx vercel deploy --prod --yes` desde la carpeta, con el árbol limpio.
- **Requisito: este PC debe estar encendido**, con Ollama, el proxy y `cloudflared` abiertos, también mientras el profesor lo corrige.

### Cómo volver a ponerlo en marcha (después de reiniciar o apagar el PC)

**Por qué hay que hacerlo:** al apagar el PC se cierran Ollama, el proxy y el túnel. Además, la dirección del túnel gratuito
**cambia cada vez**, así que hay que guardar la nueva en Vercel (`OLLAMA_URL`) y volver a desplegar. El script lo hace todo.
Mientras no se ejecute, la web sigue funcionando, pero solo con el respaldo (el Ollama del ordenador de quien la usa).

**Antes de empezar**, con internet:

```powershell
cd D:\Jaume\mesa-debate-ia
git status            # debe decir "nothing to commit, working tree clean"
git pull              # para tener lo mismo que GitHub
```

Es importante porque **el script publica en Vercel la carpeta tal como está**. Si hubiera cambios sin revisar, se publicarían.
Si `git status` muestra cambios, primero hay que decidir qué hacer con ellos (subirlos con permiso del usuario o descartarlos).

**Paso único** (en PowerShell, desde la carpeta del proyecto):

```powershell
powershell -ExecutionPolicy Bypass -File tunel\iniciar.ps1
```

El script, en 1–2 minutos:
1. Arranca Ollama si no está en marcha (`ollama serve`; si la app de la bandeja ya lo abrió, lo aprovecha).
2. Arranca el proxy con token (puerto 11500) y abre el túnel de Cloudflare en ventanas minimizadas. **No hay que cerrarlas.**
3. Lee la nueva dirección del túnel en `logs\cloudflared.log` y la guarda en Vercel como `OLLAMA_URL`.
4. Vuelve a desplegar en producción y comprueba `/api/health` durante 1 minuto como máximo.

**Ha funcionado si** termina con `LISTO: https://debate-de-ia.vercel.app ya llega a DeepSeek a través del túnel.`
Para comprobarlo más tarde, abre https://debate-de-ia.vercel.app/api/health: debe mostrar `"reachable": true` y `"modelInstalled": true`.

**Si falla**, según el mensaje:

| Mensaje del script | Qué hacer |
|---|---|
| `Ollama no arranca.` | Abre Ollama desde el menú Inicio o ejecuta `ollama serve`, y vuelve a lanzar el script |
| `Falta OLLAMA_PROXY_TOKEN en .env.local` | `.env.local` no está o le falta esa línea. El token está guardado también en Vercel, pero como secreto no se puede leer: crea uno nuevo, ponlo en `.env.local` y en Vercel (`npx vercel env add OLLAMA_PROXY_TOKEN production --sensitive --force`) |
| `El proxy no arranca.` | Puede que el puerto 11500 esté ocupado: cierra las ventanas minimizadas de `node` y repite |
| `No se obtuvo la URL del túnel` o `El túnel no responde todavía` | Suele ser la conexión a internet: espera un poco y repite. El detalle está en `logs\cloudflared.log` |
| `No se pudo guardar OLLAMA_URL en Vercel.` | La sesión de Vercel ha caducado: ejecuta `npx vercel login` (se confirma en el navegador) y repite |
| `El despliegue en Vercel ha fallado.` | Mira el error con `npx vercel inspect <url-del-despliegue> --logs` |
| `Vercel desplegado, pero /api/health no ve Ollama todavía` | Espera un minuto y abre `/api/health`. Si sigue en `false`, repite el script |

**Opciones:**
- `-SinDesplegar`: levanta Ollama, el proxy y el túnel, pero no toca Vercel. Sirve para pruebas en local; Vercel seguiría con la dirección antigua.
- **No hace falta** `OLLAMA_ORIGINS` en este PC: Vercel llega a Ollama por el túnel, no por el navegador.

**Para que no se corte mientras el profesor corrige:**
- El PC no debe apagarse ni **suspenderse**: con la suspensión se cae el túnel. En *Configuración → Sistema → Energía*, pon «Suspender» en «Nunca» mientras esté enchufado.
- Si alguien cierra las ventanas minimizadas (proxy o túnel), basta con volver a ejecutar el script.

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
Los resultados de 0613 en `pruebas/resultados/` se obtuvieron con el catálogo antiguo de personalidades. Las pruebas 3a y 3b se repitieron con los nuevos ids y siguen dando 400.

### Pruebas de la ampliación (en local, 2 de diciembre de 2026)

| Prueba | Resultado |
|---|---|
| La misma pregunta, «¿Debería prohibirse el uso de IA en las pruebas prácticas de programación?», con OpenAI `analitica` y Mistral `esceptica` o `empatica` | 200 en las dos (`c8e9b28e`, `2b1f36fc`). La escéptica encadena preguntas pidiendo datos y aporta un contraejemplo. La empática describe cómo lo vivirían estudiantes, docentes, empresas y familias. Resultados en `pruebas/resultados-ampliacion/` |
| Primer intento de la escéptica | 504 `PROVIDER_TIMEOUT`: Ollama tardó más de 180 s en la moderación. Los 4 turnos llegaron en `partialTurns`, así que el error controlado funciona. Al repetirlo: 200 en 50 s |
| Lectura en voz alta (`pruebas/voz-simulada.mjs`: **sin sonido y sin llamar a los modelos**; simula `/api/debate` con un debate guardado y sustituye la voz del navegador por una simulada) | 8 de 8 comprobaciones correctas: voces distintas (Pablo, Helena, Laura), lee los 4 turnos seguidos y se para en el último, resalta palabras, cada bot usa siempre la misma voz, y la síntesis se lee con la voz de DeepSeek. Antes se probó con la voz real: resaltado de 10 palabras distintas, Pausar y reanudar desde la misma palabra, y Siguiente durante la lectura |
| Interfaz solo con teclado (`pruebas/interfaz-teclado.mjs`, Chrome headless) | 16 de 16 comprobaciones correctas: pregunta con solo espacios sin petición, selectores, botón desactivado, turnos antes de la síntesis, navegación, filtro, foco conservado, Reproducir/Pausar y 375 px sin desbordamiento. Capturas en `pruebas/capturas-ampliacion/` |
| `tsc`, `eslint` y `npm run build` | Sin errores |

## 7. Diseño de la interfaz (decisiones del usuario)

1. La pregunta aparece **vacía**, con una sugerencia como *placeholder*. Con el campo vacío, **Tab escribe la sugerencia** (el foco se queda en el campo); con texto, Tab pasa al siguiente control como siempre.
2. Paleta **https://coolors.co/palette/d00000-ffba08-3f88c5-032b43-136f63**:
   - azul marino `#032B43`: cabecera y texto;
   - amarillo `#FFBA08`: botón y destacados;
   - azul `#3F88C5`: OpenAI;
   - rojo `#D00000`: Mistral y errores;
   - verde azulado `#136F63`: DeepSeek.
3. Primero se probó una versión desenfadada, pero el usuario la pidió **más seria**. Por eso **no hay emojis**, los textos son formales («Iniciar debate», «Síntesis de la moderadora», «Acuerdos», «Desacuerdos», «Cuestión abierta») y la tipografía es Space Grotesk para títulos e Inter para el texto.
4. Avatares con **BoopFace** (`boopface@0.9.2`, versión fija; revisado: sin dependencias ni scripts de instalación ni llamadas de red). Se usa la versión `lite`, cargada solo en el navegador.
5. **Robots según la personalidad** (`robotLooks.ts`). El color de la cabeza es el de cada IA; lo que cambia es el aspecto y las expresiones:
   Desde la ampliación hay 8 personalidades:
   - **Analítica:** cabeza algo cuadrada, ojos de corte recto y mirada fija; examina y observa.
   - **Escéptica:** cabeza cuadrada, ojos rasgados y sin antena; recela y niega con la cabeza.
   - **Pragmática:** forma equilibrada y sin antena; asiente y observa.
   - **Creativa:** muy redonda y con ojos amarillos; ojos de tragaperras y saltitos.
   - **Empática:** redondeada y con ojos rosados; corazón y asentimiento.
   - **Estratega:** ojos amarillos de corte recto; piensa y sopesa.
   - **Pedagógica:** redondeada y con ojos azul claro; guiño y asentimiento.
   - **Conciliadora:** muy redondeada; reverencia y sonrisa.

   Mientras se debate, los robots muestran la animación de espera. La moderadora muestra «éxito» al terminar y, si algo falla, el robot de la parte que ha fallado muestra «fallo».

6. **Diseño neumórfico** (ampliación). Mantiene la paleta, las fuentes, la cabecera azul marino y la ausencia de emojis.
   La configuración va en relieve, las intervenciones en un panel hundido y la síntesis destacada en verde azulado. Ver la sección 2b.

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
- **Ampliación: la moderación a veces supera los 180 s** (pasó en 1 de 4 intentos). La interfaz muestra el error de Ollama con el botón «Reintentar», y los turnos ya recibidos se conservan en `partialTurns`. Si pasa a menudo, subir `OLLAMA_TIMEOUT_MS`; Vercel corta a los 300 s por `maxDuration`.
- **Ampliación: «Siguiente» perdía el foco al llegar al último turno**, porque quedaba `disabled`. Se cambió a `aria-disabled`: se ve igual y el foco se queda.
- **Ampliación: el textarea cortaba la pregunta en el móvil.** Ahora crece con el texto (`field-sizing: content`).
- **Voz: una prueba lanzó un debate real por error** (unos céntimos). La simulación de `/api/debate` tenía un salto de línea literal dentro de una cadena; el script inyectado fallaba en silencio y se usaba el `fetch` real. Se corrigió con `String.fromCharCode(10)`, y la prueba ahora se aborta si la simulación no está activa.
- **Respaldo: dos debates reales lanzados por error en las pruebas** (unos céntimos):
  - Al reiniciar el servidor de desarrollo, `TaskStop` cerró la consola pero **no** el proceso de Next, que seguía ocupando el puerto 3000, así que el servidor nuevo no arrancó. Un `curl` que debía dar 503 lanzó un debate real (`857e23d2`).
  - Ahora, antes de cada prueba, se cierran los procesos `node` de este proyecto y se comprueba en `/api/health` que el servidor usa el Ollama esperado.
  - El otro debate real (`e6517273`, 1 ronda) sí era intencionado: era la prueba del respaldo.
- **Voz: las pruebas con voz real suenan por los altavoces** (Chrome usa las voces de Windows aunque vaya con `--mute-audio`). Por eso la prueba guardada usa una voz simulada.
- **Ampliación: los modelos a veces escriben `*cursiva*`.** Ahora se muestra como énfasis en lugar de con asteriscos.

## 9. Pendiente o recomendado

- [ ] **Regenerar las claves de OpenAI y Mistral**, porque se pegaron en el chat. Después, actualizarlas en `.env.local` y en Vercel con `npx vercel env add NOMBRE production --sensitive --force` y volver a desplegar.
- [ ] Activar la verificación en dos pasos en Vercel: https://vercel.com/account/settings/authentication
- [ ] Antes de entregar, **poner un límite de gasto** en OpenAI y Mistral: cualquiera con el link puede lanzar debates con estas claves.
- [ ] Mantener el PC encendido, con el túnel abierto, hasta que se corrija la entrega (lo ideal; si está apagado, funciona el respaldo con el Ollama del profesor). Si se reinicia, ejecutar `tunel\iniciar.ps1`.
- [x] Ampliación revisada por el usuario y subida a GitHub.
- [x] Ampliación desplegada en Vercel (automáticamente, con el push). Si hiciera falta volver a desplegar a mano:
  - desplegar en Vercel con `tunel\iniciar.ps1` o con `npx vercel deploy --prod --yes`.

  Las variables de Vercel ya están configuradas (`OPENAI_API_KEY`, `MISTRAL_API_KEY`, `OLLAMA_URL`, `OLLAMA_PROXY_TOKEN`). Hay que comprobar que `OLLAMA_URL` es la del túnel actual.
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
| `fe929f4` | Proyecto movido a `D:\Jaume\mesa-debate-ia`; `iniciar.ps1` reintenta la comprobación final |
| `5f4efc8` | Ampliación: 8 personalidades, debate recorrible (streaming, navegación, filtro, Reproducir/Pausar), diseño neumórfico, sugerencia con Tab y lectura en voz alta con una voz por bot. Revisado por el usuario y subido a GitHub con su permiso. El push desplegó en Vercel automáticamente |
| `3937b0a` | `memory.md`: registra el push y que Vercel despliega solo desde GitHub |
| `37ab57b` | Respaldo: si este equipo está apagado, la síntesis la genera el navegador con el Ollama de quien revisa; sección «Cómo revisarlo» en el README |
| `5c60d93` | `memory.md`: prueba del respaldo en Vercel, permiso de red local de Chrome, despliegue manual y límite de gasto |
| *(este commit)* | `memory.md`: instrucciones completas para volver a ponerlo en marcha tras reiniciar el PC |

## 11. Registro de cambios

Cada cambio se apunta aquí (ver la regla al principio) con la fecha, qué se cambió, los archivos y el motivo.

| Fecha | Cambio | Archivos | Motivo |
|---|---|---|---|
| 2026-12-02 | Proyecto copiado a `D:\Jaume\mesa-debate-ia`; desde entonces se trabaja solo aquí | — | Petición del usuario |
| 2026-12-02 | Regla: todo cambio se apunta en `memory.md` | `memory.md` | Petición del usuario |
| 2026-12-02 | Catálogo con las 8 personalidades del enunciado y su descripción breve | `src/lib/personalities.ts` | Ampliación, punto 1 |
| 2026-12-02 | Aspecto de los robots para las 8 personalidades | `src/app/robotLooks.ts` | Mantener la estética de un robot por personalidad |
| 2026-12-02 | Endpoint con modo NDJSON (turnos en directo), `precheckOllama`, *hooks* e `INTERNAL_ERROR` | `route.ts`, `debate.ts`, `debate-types.ts` | Ampliación, punto 2: mostrar las intervenciones antes de la síntesis |
| 2026-12-02 | Interfaz reescrita: validación sin petición, espera, reintento, navegación, contador, filtro y Reproducir/Pausar | `src/app/DebateApp.tsx` | Ampliación, punto 2 |
| 2026-12-02 | Diseño neumórfico, foco visible, estados activo y desactivado, pantalla estrecha | `globals.css`, `page.module.css` | Ampliación, punto 3 |
| 2026-12-02 | El botón de enviar solo se desactiva mientras se genera; con la pregunta vacía muestra un mensaje y no hace la petición | `DebateApp.tsx` | Que, usando el teclado, se vea por qué no se envía |
| 2026-12-02 | Anterior/Siguiente con `aria-disabled`, textarea que crece y énfasis Markdown | `DebateApp.tsx`, `page.module.css` | Fallos vistos en las pruebas con teclado y en el móvil |
| 2026-12-02 | Pruebas: ids nuevos en las pruebas 1–3, prueba 4 (escéptica frente a empática), `interfaz-teclado.mjs` y capturas | `pruebas/*` | Pruebas que pide la ampliación |
| 2026-12-02 | README y `pruebas/README.md` actualizados | `README.md`, `pruebas/README.md` | Documentar la ampliación |
| 2026-12-02 | Tab con el campo de la pregunta vacío escribe la pregunta sugerida (constante `SUGGESTION`; no lo hace con Shift+Tab, con solo espacios ni si ya hay texto, para no atrapar el foco). El texto de ayuda lo indica. Prueba añadida a `interfaz-teclado.mjs`; verificada aparte con 6 comprobaciones sin lanzar debates | `DebateApp.tsx`, `pruebas/interfaz-teclado.mjs` | Petición del usuario |
| 2026-12-02 | Lectura en voz alta al reproducir, con subrayado de lo leído y resaltado de la palabra actual (Web Speech API; por frases, retoma tras pausar y estima la posición si el navegador no informa de cada palabra) | `src/app/useNarrator.ts` (nuevo), `DebateApp.tsx`, `page.module.css` | Petición del usuario |
| 2026-12-02 | Una voz distinta por bot (OpenAI → Pablo, Mistral → Helena, DeepSeek → Laura) con tono propio, nombre de la voz visible y botón «Escuchar la síntesis» con la voz de DeepSeek | `useNarrator.ts`, `DebateApp.tsx`, `page.module.css` | Petición del usuario: distinguir a los bots por la voz |
| 2026-12-02 | Prueba sin sonido ni coste `pruebas/voz-simulada.mjs` (8/8) | `pruebas/voz-simulada.mjs` | Verificar la voz sin altavoces ni llamadas de pago |
| 2026-12-02 | Commit y push a GitHub de toda la ampliación | — | Orden del usuario tras revisarla |
| 2026-12-02 | Push de `5f4efc8` (se reintentó porque el aula se quedó sin internet un rato). Vercel lo desplegó solo; producción comprobada: `/api/health` correcto, Ollama alcanzable por el túnel | — | Descubierto: Vercel está conectado a GitHub |
| 2026-12-02 | Pregunta del usuario: cómo puede corregir el profesor si este PC está apagado. Se eligió el respaldo en el navegador | — | Pregunta del usuario |
| 2026-12-02 | Respaldo: si el servidor no llega a Ollama, la síntesis la genera el navegador con el Ollama de quien usa la web. El debate acepta `moderation: "servidor" \| "navegador"` (validado). Las instrucciones de la moderadora están en un módulo compartido. La síntesis indica dónde se generó y, si no hay ningún Ollama, se muestra un error sin gasto | `src/lib/moderation.ts` (nuevo), `debate-types.ts`, `validation.ts`, `debate.ts`, `route.ts`, `streamReply.ts`, `DebateApp.tsx` | Petición del usuario: que funcione sin este equipo |
| 2026-12-02 | README: sección «Cómo revisarlo» con los pasos para el Ollama de quien revisa. Pruebas del respaldo documentadas | `README.md`, `pruebas/README.md` | Que el profesor sepa qué hacer |
| 2026-12-02 | Limpieza de dos avisos del lint (`LABEL` sin usar en `debate.ts`; función sin usar en `voz-simulada.mjs`) | `debate.ts`, `pruebas/voz-simulada.mjs` | Lint limpio |
| 2026-12-02 | Push de `37ab57b`. Vercel no lo desplegó solo, así que se desplegó a mano (`vercel deploy --prod`); producción comprobada (`moderation` inválido → 400) | — | Orden del usuario |
| 2026-12-02 | Prueba del respaldo en Vercel: con el proxy parado, debate de 1 ronda y síntesis en el navegador con el Ollama de este equipo (33 s). Después, proxy arrancado de nuevo y Vercel con `reachable: true` | — | Orden del usuario: comprobar que funciona sin este equipo |
| 2026-12-02 | **Estado de este PC tras la prueba:** Ollama queda en marcha como `ollama serve` (ventana minimizada) con `OLLAMA_ORIGINS=https://debate-de-ia.vercel.app`, solo para ese proceso; no se cambió la configuración del sistema. Se cerró la app de la bandeja de Ollama; se puede volver a abrir sin problema | — | Necesario para la prueba |
| 2026-12-02 | Instrucciones completas para volver a ponerlo en marcha tras reiniciar el PC: comprobaciones previas (`git status` limpio, porque el script publica la carpeta), qué hace el script, cómo saber que ha funcionado, tabla de errores y evitar la suspensión. Aviso al principio del archivo | `memory.md` | Petición del usuario |
