# Guía: probar el agente con un bot de Telegram

Sirve para probar el menú, las fichas y las reglas mientras llega el chip de WhatsApp. El mismo motor atiende después WhatsApp; las fichas no cambian.

Regla de oro: ningún token ni clave se pega en el chat ni en un documento. Van solo como variables de entorno, donde corra el motor.

## 1. Crear el bot (5 minutos, gratis)
1. En Telegram, abre la conversación con BotFather (la cuenta oficial, con el visto azul).
2. Envía `/newbot`, elige un nombre visible y un nombre de usuario que termine en "bot".
3. BotFather te entrega un token. Guárdalo en tu gestor de contraseñas; es la variable `TELEGRAM_TOKEN`.
4. Opcional: con `/setprivacy` y `/setjoingroups` puedes impedir que lo agreguen a grupos. El motor igual ignora los grupos.

## 2. Clave de Claude
Necesitas una de estas dos claves, con un tope de gasto mensual bajo (por ejemplo, 10 dólares). Cada mensaje que responde la IA gasta un poco.

- `ANTHROPIC_API_KEY`: Claude directo, desde la consola de Anthropic.
- `OPENROUTER_API_KEY`: OpenRouter, una sola clave para modelos de Anthropic, Google, OpenAI y otros. Por defecto usa `anthropic/claude-haiku-5.5`; cámbialo con `OPENROUTER_MODELO`.

Si cargas las dos, `IA_PROVEEDOR` dice cuál usar por defecto, y cada ficha de negocio puede elegir otro con `"ia": { "proveedor": "openrouter", "modelo": "..." }`.

## 3. Dónde correrlo
**Opción A, tu computador (recomendada para partir):** no necesita sitio ni dirección pública.
1. Instala Node.js 20 o más nuevo.
2. Copia la carpeta del motor, abre una terminal en ella y ejecuta `npm install`.
3. Define `TELEGRAM_TOKEN` y una clave de IA en esa terminal (no en un archivo que se suba a un repositorio).
4. Ejecuta `npm start`. Mientras la terminal esté abierta, el bot responde.

**Opción B, sitio Node.js en Hostinger:** queda funcionando todo el día. El archivo `sitio.json` ya trae el modo webhook y la dirección del sitio, y el secreto del webhook se calcula solo a partir del token. En el panel del sitio cargas solo `TELEGRAM_TOKEN` y una clave de IA, `ANTHROPIC_API_KEY` u `OPENROUTER_API_KEY` (y más adelante `TELEGRAM_PERMITIDOS`). Si cambias de dominio, cambia `URL_PUBLICA` en `sitio.json` o como variable.

## 4. Limitar quién lo usa
1. Escríbele `/miid` al bot: te responde tu número de usuario, sin usar la IA.
2. Ponlo en `TELEGRAM_PERMITIDOS` (puedes sumar otros separados por coma) y reinicia. Desde ahí el bot ignora a cualquier otra persona.

## 5. Qué probar
- `/start` muestra el menú de negocios; `/start EN` entra directo a Entre Novios.
- "menu" vuelve al menú; "persona" deja un aviso y pausa al asistente.
- Pregunta precios, pide descuentos o un precio más bajo: el motor no debe aceptarlo.
