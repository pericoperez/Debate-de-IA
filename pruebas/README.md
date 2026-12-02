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
