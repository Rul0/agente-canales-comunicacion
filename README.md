# Agente de WhatsApp con IA (prototipo)

Motor único que atiende un número de WhatsApp para varios negocios. Cada negocio es una "ficha" en `negocios/`. El cliente elige el negocio en un menú (o llega con un código como `#EN`) y la IA responde con la información y las reglas de esa ficha.

## Qué hace
- Menú de negocios con lista interactiva de WhatsApp; palabra "menú" para volver.
- Encender y apagar el motor completo o cada negocio, sin reiniciar.
- Reglas que la IA no puede saltarse, revisadas también en código: nunca un precio bajo el mínimo publicado, nunca montos si no hay precios, nada de descuentos ni temas prohibidos. Si falla una regla, se envía la respuesta segura y queda un aviso.
- Derivación a una persona ("persona", o cuando la IA lo decide): el asistente queda en pausa con ese cliente.
- Avisos de derivación y de clientes interesados en `data/avisos.jsonl` y, si se configura, por un webhook.
- Canales: WhatsApp directo con la API oficial de Meta y un bot de Telegram para pruebas. Pueden funcionar a la vez. Otro proveedor (Kapso, Instagram, web) se agrega con la misma interfaz (`leerMensajes`, `enviarTexto`, `enviarMenu`).

## Estructura
- `src/server.js`: webhook de Meta y panel de administración.
- `src/router.js`: menú, códigos, pausa, horario y encendido.
- `src/agente.js`: llamada a Claude con respuesta en JSON.
- `src/validador.js`: reglas revisadas en código.
- `src/conexiones/`: Meta, Telegram, varias a la vez (`multiple.js`) y una conexión de consola para pruebas.
- `negocios/*.json`: una ficha por negocio.
- `vitrina.json`: textos del número vitrina (menú, mensajes de apagado y derivación).

## Probar en tu computador
```
npm install
npm test
npm run simular -- --sin-ia
```
`--sin-ia` usa respuestas fijas y no gasta. Sin esa opción el simulador llama a la IA: Claude directo (`ANTHROPIC_API_KEY`) u OpenRouter (`OPENROUTER_API_KEY`). Los proveedores están en `src/proveedores/` y cada ficha puede elegir el suyo con el bloque `ia`.

## Variables de entorno
Ver `.env.example`. Los valores reales van solo en las variables de entorno del sitio en Hostinger, nunca en el repositorio ni en el chat.

## Panel de administración
Todas las rutas piden la cabecera `Authorization: Bearer <ADMIN_TOKEN>`.
- `GET /admin/estado`: motor y negocios encendidos.
- `GET /admin/avisos`: últimos avisos.
- `POST /admin/motor/encender` y `/admin/motor/apagar`.
- `POST /admin/negocios/<id>/encender` y `/admin/negocios/<id>/apagar`.

## Agregar un negocio
1. Copia una ficha de `negocios/` y cambia `id`, `codigo` (2 o 3 letras) y `titulo_menu` (máximo 24 caracteres).
2. Completa descripción, preguntas frecuentes, precios y `precio_minimo`, temas prohibidos y datos a pedir.
3. Si no hay precios confirmados, deja `precios` vacío: la IA no dará montos.
4. Reinicia el sitio y enciéndelo desde el panel.

## Guías
- Probar con Telegram: `docs/GUIA-TELEGRAM.md`.
- Conectar el número de WhatsApp: `docs/GUIA-META.md`.
