# Pruebas (0613)

Requisitos: `npm run dev` en marcha, Ollama abierto con `deepseek-r1:8b`, claves en `.env.local`.
Todas las peticiones están en esta carpeta como JSON. Las respuestas se guardan en `resultados/` y el registro del servidor en `../logs/servidor.log`.

```powershell
powershell -ExecutionPolicy Bypass -File pruebas\ejecutar.ps1          # pruebas 1, 2 y 3
powershell -ExecutionPolicy Bypass -File pruebas\ejecutar.ps1 -Solo 1  # solo el debate completo
```

O una a una con curl:

```powershell
curl.exe -s -H "Content-Type: application/json" --data-binary "@pruebas/1-debate.json" http://localhost:3000/api/debate
```

## 1. Debate completo

`1-debate.json`: OpenAI = `optimista`, Mistral = `esceptica`, 2 rondas.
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
en memoria). Por eso `OLLAMA_TIMEOUT_MS` vale 180 s por defecto.
