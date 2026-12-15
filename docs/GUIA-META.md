# Guía: conectar tu número prepago directo a Meta

Esta guía es para Javier. Los nombres de los menús de Meta cambian seguido; si algo no calza, busca la opción con un nombre parecido.

Regla de oro: ninguna clave, token o contraseña se pega en el chat ni en un documento. Cada una va directo a las variables de entorno del sitio en Hostinger.

## 1. El chip
1. Compra un chip prepago e inscríbelo con tu cédula (desde agosto de 2026 es obligatorio para poder recargarlo).
2. Déjalo en un teléfono barato, sin instalar WhatsApp en ese número. Solo debe recibir el SMS o la llamada con el código.
3. Pregunta en la compañía cuánto tiempo puede estar sin recarga antes de que den de baja el número, y anota una recarga periódica.

## 2. Cuenta de Meta
1. Crea un portafolio comercial de Meta a tu nombre o al de tu EIRL.
2. Más adelante verifica el negocio: sin verificar puedes registrar 2 números; verificado, hasta 20.

## 3. App de desarrollador
1. En el portal de desarrolladores de Meta, crea una app de tipo empresa con el caso de uso WhatsApp y asóciala a tu portafolio.
2. Agrega el número del chip, el nombre visible (lo revisa Meta) y confirma con el código que llega por SMS.
3. Define el PIN de verificación en dos pasos y guárdalo en tu gestor de contraseñas.
4. Si Meta pide un medio de pago para mensajes, eso es decisión tuya. Las respuestas a clientes que escriben primero son gratis dentro de 24 horas.

## 4. Claves para el motor (todas a Hostinger)
1. Crea un usuario del sistema en tu portafolio y genera un token permanente con los permisos de mensajería y administración de WhatsApp. Pégalo en Hostinger como `META_TOKEN`.
2. Copia la clave secreta de la app (configuración básica) a `META_APP_SECRET`.
3. Copia el identificador del número de teléfono a `META_PHONE_NUMBER_ID` (no es secreto).
4. Inventa una frase larga para `META_VERIFY_TOKEN`.
5. Crea una clave en la consola de Anthropic, ponle un límite de gasto mensual y pégala en `ANTHROPIC_API_KEY`.
6. Genera un valor largo al azar para `ADMIN_TOKEN` (es la llave del panel para encender y apagar).

## 5. Webhook
1. En la configuración de WhatsApp de la app, pon la dirección del sitio terminada en `/webhook` y el mismo `META_VERIFY_TOKEN`.
2. Suscríbete al campo de mensajes.
3. Pasa la app a modo activo (pide una dirección de política de privacidad).

## 6. Prueba
1. Escribe "hola" al número desde tu teléfono personal: debe aparecer el menú.
2. Prueba "persona", "menú" y un código como `#EN`.
3. Apaga y enciende un negocio desde el panel.
