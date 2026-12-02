# Pruebas (0613 y ampliación)

Requisitos: `npm run dev` en marcha, Ollama abierto con `deepseek-r1:8b`, claves en `.env.local`.
Todas las peticiones están en esta carpeta como JSON. Las respuestas de las pruebas 1–3 se guardan en `resultados/`, las de la
ampliación (prueba 5) en `resultados-ampliacion/` y el registro del servidor en `../logs/servidor.log`.

> **Nota:** las respuestas guardadas en `resultados/` son las de 0613, obtenidas con el catálogo anterior de personalidades
> (`optimista`, `esceptica`, `pragmatica`, `etica`, `provocadora`). En la ampliación el catálogo pasó a las 8 personalidades del
> enunciado y los JSON de las pruebas 1–3 se actualizaron a los nuevos identificadores (`optimista` → `analitica`).
> Las pruebas 3a y 3b se repitieron con los nuevos identificadores (siguen dando 400).

```powershell
powershell -ExecutionPolicy Bypass -File pruebas\ejecutar.ps1          # pruebas 1, 2, 3 y la de la ampliación
powershell -ExecutionPolicy Bypass -File pruebas\ejecutar.ps1 -Solo 1  # solo el debate completo
powershell -ExecutionPolicy Bypass -File pruebasejecutar.ps1 -Solo 4  # solo los dos debates de la ampliación (prueba 5)
```

O una a una con curl:

```powershell
curl.exe -s -H "Content-Type: application/json" --data-binary "@pruebas/1-debate.json" http://localhost:3000/api/debate
```

## 1. Debate completo

`1-debate.json`: OpenAI = `analitica`, Mistral = `esceptica`, 2 rondas (en 0613 OpenAI era `optimista`).
Muestra `turns[]` (4 intervenciones reales con `speaker` y `model`) y `moderation` (síntesis de DeepSeek).
En `logs/servidor.log` se ven las tres integraciones (`→ llamada openai`, `→ llamada mistral`, `→ llamada ollama`) con
modelo, turno, estado y milisegundos, sin ninguna credencial.

## 2. Personalidades

`2-perfil-cambiado.json` es idéntico a `1-debate.json` salvo `profiles.mistral`: `esceptica` → `pragmatica`.
Compara `turns[1].text` (primera intervención de Mistral) en `resultados/1-debate-completo.json` y
`resultados/2-perfil-cambiado.json`: la escéptica pregunta y señala riesgos, y la pragmática propone pasos concretos.
El recorrido de la selección hasta el modelo se explica en el README principal («Cómo llega la personalidad al modelo»).

## 3. Entrada inválida

- `3a-pregunta-vacia.json` (`"question": "   "`) → **400** `INVALID_INPUT`, «La pregunta no puede estar vacía».
- `3b-perfil-desconocido.json` (`"mistral": "pirata"`) → **400** `INVALID_INPUT`, «Perfil desconocido…».

En el registro aparece `✗ rechazada … llamadas_a_modelos=0` y **no** aparece ninguna línea `→ llamada …`.

## 4. Ollama no disponible

1. Cierra Ollama: icono de la bandeja → *Quit Ollama* (o `Stop-Process -Name ollama*`).
2. `curl.exe -s -H "Content-Type: application/json" --data-binary "@pruebas/1-debate.json" http://localhost:3000/api/debate`
   → **503** `{"error":{"code":"PROVIDER_UNAVAILABLE","failedPart":"ollama","stage":"comprobacion",…}}`.
   El servidor lo detecta antes de llamar a OpenAI y Mistral, así que no se gastan llamadas de pago.
3. Vuelve a abrir Ollama (menú Inicio → Ollama, o `ollama serve`), comprueba `curl.exe http://localhost:3000/api/health`
   (`"reachable": true`) y repite la petición: **200** con el debate completo.

---

## Resultados obtenidos (2 de diciembre de 2026)

Las respuestas completas están en [`resultados/`](resultados/) y el registro del servidor en [`resultados/servidor.log`](resultados/servidor.log).

| Prueba | Resultado | Evidencia |
|---|---|---|
| 1. Debate completo | **200**: 4 turnos reales (gpt-4.1-mini y mistral-small-latest) y síntesis de deepseek-r1:8b (2 acuerdos, 2 desacuerdos, 1 cuestión abierta) | `1-debate-completo.json`, petición `3cbcdf21` en el log |
| 2. Personalidades | **200**: cambia solo el perfil de Mistral (`esceptica` → `pragmatica`) | `2-perfil-cambiado.json`, petición `9cdfcb3c` |
| 3. Entrada inválida | **400** `INVALID_INPUT` en los dos casos; `llamadas_a_modelos=0` y ninguna línea `→ llamada` | `3a-…json`, `3b-…json` |
| 4. Ollama no disponible | Detenido: **503** `PROVIDER_UNAVAILABLE`, `failedPart: "ollama"`, sin llamar a OpenAI ni a Mistral. Reiniciado: **200** con el debate completo | `4a-ollama-detenido.json` (`116df53a`), `4b-ollama-reiniciado.json` (`1990945f`) |

El log identifica las tres integraciones con proveedor, modelo, turno, estado y tiempo:

```
[debate 3cbcdf21] → llamada openai       stage=debate turn=1 model=gpt-4.1-mini profile=optimista
[debate 3cbcdf21] ← respuesta openai     status=ok turn=1 ms=3105 chars=689
[debate 3cbcdf21] → llamada mistral      stage=debate turn=2 model=mistral-small-latest profile=esceptica
[debate 3cbcdf21] ← respuesta mistral    status=ok turn=2 ms=1611 chars=645
[debate 3cbcdf21] → llamada ollama       stage=moderacion model=deepseek-r1:8b url=http://127.0.0.1:11434/api/chat
[debate 3cbcdf21] ← respuesta ollama     status=ok ms=110025 acuerdos=2 desacuerdos=2
```

### Diferencia concreta entre perfiles (primera intervención de Mistral, misma pregunta)

- **Escéptica crítica** (`1-debate-completo.json`, turno 2): cuestiona y pregunta.
  *«¿Cómo garantizas que un alumno que usa IA para responder demuestra competencia real? Integrar IA sin reformular los
  criterios de evaluación es como dar un Ferrari a quien no sabe conducir…»*
- **Pragmática** (`2-perfil-cambiado.json`, turno 2): propone un plan con pasos numerados, plazos y costes.
  *«1. Hoy: enviar un correo a profesores con ejemplos de preguntas que la IA no puede responder bien… 2. Esta semana: …
  Coste: 0€ … 3. En 1 mes: formar a profesores en diseño de pruebas anti-IA. Coste: 200€»*

La selección llega así: el navegador envía `"profiles": {"mistral": "pragmatica"}`. El servidor lo valida y `buildMessages()`
pone las instrucciones de ese perfil («Respondes siempre con propuestas concretas: pasos numerados, plazos, responsables o
costes aproximados») en el mensaje `system` de Mistral. El resto de la petición es idéntico.

El cambio también se nota en la otra parte: con la escéptica, OpenAI se defiende («Tienes razón en que… pero»). Con la
pragmática, responde «Totalmente de acuerdo contigo, tu plan…». Y la moderadora encuentra 3 acuerdos en lugar de 2.

### Observación

DeepSeek se ejecuta en la GPU de este equipo (`ollama ps` → `100% GPU`). Aun así, la moderación tarda entre 40 y 110 s: la primera vez incluye cargar el modelo
en memoria. Por eso `OLLAMA_TIMEOUT_MS` vale 180 s por defecto.

---

## 5. Ampliación: misma pregunta cambiando solo una personalidad

Pregunta del enunciado: **«¿Debería prohibirse el uso de IA en las pruebas prácticas de programación?»**, 2 rondas.

| Petición | OpenAI | Mistral |
|---|---|---|
| `4a-ampliacion-esceptica.json` | `analitica` | `esceptica` |
| `4b-ampliacion-empatica.json` | `analitica` | **`empatica`** (lo único que cambia) |

```powershell
powershell -ExecutionPolicy Bypass -File pruebas\ejecutar.ps1 -Solo 4
```

### Resultados (2 de diciembre de 2026)

Las respuestas están en [`resultados-ampliacion/`](resultados-ampliacion/) y el registro en [`resultados-ampliacion/servidor.log`](resultados-ampliacion/servidor.log).

| Debate | Resultado | Archivo / petición |
|---|---|---|
| Mistral Escéptica (1.er intento) | **504** `PROVIDER_TIMEOUT`, `failedPart: "ollama"`, `stage: "moderacion"`: DeepSeek superó los 180 s. Los 4 turnos llegan en `partialTurns`. Sirve de ejemplo del error controlado | `4a-mistral-esceptica-intento1-504.json` (`5a251524`) |
| Mistral Escéptica (repetido) | **200** en 50 s: 4 turnos y la síntesis (3 acuerdos, 2 desacuerdos) | `4a-mistral-esceptica.json` (`c8e9b28e`) |
| Mistral Empática | **200**: 4 turnos y la síntesis (3 acuerdos, 2 desacuerdos) | `4b-mistral-empatica.json` (`2b1f36fc`) |

### Diferencia concreta (turno 2, primera intervención de Mistral)

- **Escéptica**: encadena preguntas que piden pruebas y aporta un contraejemplo.
  *«¿Qué pruebas concretas tienes de que prohibir la IA mejora la evaluación? […] ¿has medido el efecto real? ¿O es solo una
  suposición basada en principios abstractos? […] Un contraejemplo: en entornos reales, los programadores usan IA para optimizar código»*
- **Empática**: no pide datos; describe cómo lo vivirían las personas implicadas, nombrándolas.
  *«Imagina a un estudiante con dificultades económicas que depende de herramientas gratuitas para aprender: sin IA, se siente
  frustrado […] Los docentes, por su parte, tendrían que diseñar pruebas más estrictas, aumentando su carga de trabajo y
  generando estrés. Las empresas buscarían candidatos con experiencia en IA…»*

En el turno 4 se repite el patrón: la escéptica insiste en «sigue sin evidencias. ¿Qué datos respaldan…?» y la empática
habla de que los estudiantes «se sentirían engañados» y de las familias que «cuestionarían la coherencia del sistema».

OpenAI, que **no cambia** (`analitica`), mantiene en los dos debates su estilo: «Parto de que…», «Primero…, Segundo…». Pero se
adapta al rival. Ante la escéptica reconoce que «no existen aún estudios concluyentes» y que su argumento es «preventivo».
Ante la empática admite que la IA «puede ser una herramienta valiosa para quienes tienen menos recursos». La moderadora lo
refleja: con la empática anota como acuerdo la equidad en el acceso a la tecnología; con la escéptica, el desacuerdo es
«evaluación idealista frente a realista».

### Pruebas de la interfaz (navegador)

Hechas con Chrome headless controlado por el protocolo DevTools, enviando solo eventos de teclado (Tab, Shift+Tab, flechas,
Enter, Ctrl+Enter). Detalle abajo.

Script: [`interfaz-teclado.mjs`](interfaz-teclado.mjs) (`node pruebas/interfaz-teclado.mjs <carpeta>`). Resultado: **16/16 comprobaciones
correctas** y **1 sola petición** a `/api/debate` (la pregunta con solo espacios no generó ninguna).

| Comprobación | Resultado |
|---|---|
| Pregunta con solo espacios (Ctrl+Enter y botón) | No hay petición; el campo se marca inválido y se explica |
| Pregunta sugerida con Tab (añadida después) | Con el campo vacío, Tab escribe la sugerencia y el foco se queda; el siguiente Tab pasa al selector. Shift+Tab, un campo con solo espacios o con texto no autocompletan |
| Selectores con el teclado (flechas) | Cambian y muestran la descripción de la personalidad |
| Durante la generación | Botón desactivado con «Generando debate…»; el primer turno aparece antes de la síntesis («Turno 1 de 4 · generando el siguiente…») |
| Navegación | Punto de la línea de tiempo, flechas ← →, Anterior desactivado en el turno 1, Siguiente con Enter; el foco no se pierde en el último turno |
| Filtro | «Mistral» → «Turno 1 de 2 · solo Mistral» y solo turnos de Mistral; «Todos» vuelve al turno 1 |
| Reproducir / Pausar | Se activan y desactivan con Enter (`aria-pressed`) |
| Pantalla estrecha (375 px) | Sin desbordamiento horizontal (`scrollWidth = 375`) |

Capturas en [`capturas-ampliacion/`](capturas-ampliacion/): inicio, pregunta vacía, foco en un selector, cargando, primer turno
antes de la síntesis, resultado, navegación filtrada con foco y pantalla estrecha.

### Respaldo: síntesis desde el navegador (añadido después)

Para revisar la web con este equipo apagado. Se probó en local, arrancando el servidor con `OLLAMA_URL=http://127.0.0.1:9`, un
puerto sin nada: el servidor no llega a Ollama, pero el navegador sí llega al Ollama de este ordenador.

Pruebas:
1. **Servidor sin Ollama, navegador con Ollama** (1 ronda):
   - el navegador pide `moderation: "navegador"`;
   - el servidor hace los 2 turnos y registra `→ moderación en el navegador` sin llamar a Ollama;
   - la síntesis se genera en el navegador en 36 s y su cabecera dice «Ollama de este ordenador».
2. **Sin Ollama en ningún sitio** (simulando que el navegador tampoco llega):
   - aparece el error «La moderadora (DeepSeek en Ollama) no está disponible…» con los pasos para instalarlo;
   - **0 peticiones** a `/api/debate` y 0 llamadas a modelos.
3. **Camino normal** (servidor con Ollama), por curl: **200** con la síntesis `via: "servidor"`.
4. **Validación:** `"moderation": "pirata"` da **400** `INVALID_INPUT`.
5. **Sin `moderation` y con el servidor sin Ollama**, por curl: sigue dando **503** `PROVIDER_UNAVAILABLE` en la fase `comprobacion`, como en 0613.

### Lectura en voz alta (añadida después)

Script: [`voz-simulada.mjs`](voz-simulada.mjs) (`node pruebas/voz-simulada.mjs <carpeta>`). **No suena y no llama a los modelos.**
Simula `/api/debate` con `resultados-ampliacion/4b-mistral-empatica.json` y sustituye la voz del navegador por una simulada.
Esa voz anota qué voz y qué tono pide la app, y emite los eventos de palabra como una voz real.

Resultado: **8/8**.
- **Voces:** hay una distinta por bot (Pablo, Helena y Laura), y cada bot habla siempre con la misma.
- **Reproducción:** lee los turnos 1 → 4 seguidos y se detiene en el último, resaltando las palabras.
- **Síntesis:** se lee con la voz de DeepSeek, también con resaltado.

Antes se probó una vez con la voz real de Windows:
- se resaltaron 10 palabras distintas, en orden;
- Pausar dejó el resaltado quieto y, al reanudar, siguió desde la misma palabra;
- Siguiente, durante la lectura, pasó a leer el turno 2.

### Avatares y expresiones (actividad de avatares, 2 de diciembre de 2026)

1. **Validación de `expresion`** (`node pruebas/expresiones.test.mts`, sin red): **9 de 9**. El catálogo tiene 28; una expresión válida se
   conserva; si falta, si es desconocida (`"happy"`) o tiene mayúsculas (`"Wary"`), se usa `idle` y se conserva el texto; se acepta
   el JSON dentro de un bloque ```json; una respuesta sin JSON se usa como texto con `idle`; lo mismo para la moderadora.
2. **Debate real de 1 ronda** (`resultados-avatares/debate-real-1-ronda.json`): «¿Deberían los institutos prohibir el móvil durante el
   recreo?», OpenAI `esceptica` y Mistral `empatica`. **200 en 35 s**: OpenAI eligió `wary` (duda y pide datos), Mistral `love` (habla
   de una alumna que se siente excluida) y DeepSeek `ponder` (quedan dudas). El primer intento dio 504: la moderación superó los 180 s
   (ya había pasado en la ampliación); llamando a Ollama directamente con el mismo prompt tardó 31 s. Desde entonces DeepSeek tiene
   un tope de 1500 tokens (`num_predict`; una síntesis normal ocupa unos 570), para que una generación desbocada falle rápido.
3. **Prueba de los 28 estados en Chrome** (`node pruebas/avatares-28.mjs <carpeta> [url]`, sin voz y sin llamar a los modelos):
   **23 de 23**. Recorre los 28 turnos con → y en cada uno comprueba que el avatar activo es el del modelo del turno, que muestra
   «Habla ahora» y que se llamó a `play(turno.expresion)` **en ese avatar** (se intercepta `BoopFace.prototype.play`; `idle` es
   `reset()` y `wake` duerme y despierta). También: ← repite la expresión del turno anterior, clic en la línea de turnos, filtro
   DeepSeek (9 turnos), Reproducir (avanza y hace `play()`), 0 peticiones a `/api/debate`, 375 px sin desbordamiento y avatares de
   56 px, movimiento reducido (`motion="reduce"`, fondo quieto y el texto sigue indicando quién habla), y el indicativo de Tab y el
   atajo Ctrl + Enter junto al botón.
4. **Lectura en voz alta** (`voz-simulada.mjs`, ahora con el debate real del punto 2): **9 de 9**. Lee los 2 turnos y la conclusión
   como último paso, la conclusión con la voz de DeepSeek.
5. **`interfaz-teclado.mjs`** no se ha repetido porque lanza un debate real de 2 rondas; las etiquetas y botones que usa no han cambiado.
6. `tsc`, `eslint` y `npm run build`: sin errores.

