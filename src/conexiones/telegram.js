// Conexión con un bot de Telegram (Bot API oficial). Sirve para probar el
// motor mientras no hay número de WhatsApp, y queda como un canal más.
// Misma interfaz que las otras conexiones: leerMensajes(), enviarTexto(), enviarMenu().
//
// Dos formas de recibir mensajes:
// - sondeo (getUpdates): no necesita dirección pública; sirve para probar
//   desde cualquier computador o en el hosting.
// - webhook: Telegram llama a /telegram/webhook con una cabecera secreta.
import { igualSeguro } from './meta.js';

const API = 'https://api.telegram.org';
const PREFIJO = 'tg:';

export class ConexionTelegram {
  /**
   * @param {object} o
   * @param {string[]} [o.permitidos] ids de usuarios de Telegram que pueden usar el bot.
   *   Vacío = cualquiera. Mientras se prueba conviene limitarlo, porque cada mensaje gasta en la API de Claude.
   */
  constructor({ token, secreto = '', permitidos = [], fetchFn = globalThis.fetch, espera = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
    if (!token) throw new Error('Falta la variable TELEGRAM_TOKEN');
    this.permitidos = new Set(permitidos.map(String).filter(Boolean));
    // El token va en la URL de la API: se guarda fuera de la vista de JSON.stringify y de los registros.
    Object.defineProperty(this, 'token', { value: token, enumerable: false });
    Object.defineProperty(this, 'secreto', { value: secreto, enumerable: false });
    Object.assign(this, { fetchFn, espera });
    this.nombre = 'telegram';
    this.prefijo = PREFIJO;
    this.ruta = '/telegram/webhook';
    this.cabeceraFirma = 'x-telegram-bot-api-secret-token';
  }

  /** Confirma que el POST viene de Telegram. Sin secreto configurado, rechaza todo. */
  firmaValida(_cuerpoCrudo, cabecera) {
    return Boolean(this.secreto) && typeof cabecera === 'string' && igualSeguro(cabecera, this.secreto);
  }

  /** Convierte una actualización de Telegram en mensajes simples: {id, cliente, texto, opcionId}. */
  leerMensajes(update) {
    if (!update || typeof update.update_id !== 'number') return [];
    const id = `${PREFIJO}${update.update_id}`;

    const m = update.message;
    if (m) {
      if (m.chat?.type !== 'private' || m.from?.is_bot) return []; // solo conversaciones uno a uno
      const cliente = `${PREFIJO}${m.chat.id}`;
      // "/miid" responde el número de usuario sin pasar por la IA, para armar la lista de permitidos.
      if (/^\/miid(?:@\w+)?$/i.test(String(m.text ?? '').trim())) {
        return [{ id, cliente, texto: '', opcionId: '', tipo: 'miid', soloCanal: true, usuario: String(m.from?.id ?? '') }];
      }
      if (!this.#permitido(m.from?.id)) return [];
      const msg = { id, cliente, texto: '', opcionId: '', tipo: 'text' };
      if (typeof m.text === 'string') msg.texto = traducirComando(m.text);
      else msg.tipo = 'otro'; // fotos, audios, stickers: el router responde que solo lee texto
      return [msg];
    }

    const cb = update.callback_query;
    if (cb) {
      if (cb.message?.chat?.type !== 'private' || !this.#permitido(cb.from?.id)) return [];
      return [{
        id, cliente: `${PREFIJO}${cb.message.chat.id}`, texto: '', opcionId: String(cb.data ?? ''),
        tipo: 'interactive', callbackId: cb.id,
      }];
    }
    return [];
  }

  /** Telegram deja el botón "cargando" hasta que se confirma la pulsación. */
  async alRecibir(msg) {
    if (msg.callbackId) await this.#llamar('answerCallbackQuery', { callback_query_id: msg.callbackId });
    if (msg.tipo === 'miid') await this.enviarTexto(msg.cliente, `Tu número de usuario de Telegram es ${msg.usuario}`);
  }

  #permitido(usuario) {
    return this.permitidos.size === 0 || this.permitidos.has(String(usuario ?? ''));
  }

  enviarTexto(cliente, texto) {
    return this.#llamar('sendMessage', { chat_id: chatId(cliente), text: String(texto).slice(0, 4096) });
  }

  enviarMenu(cliente, { cuerpo, opciones }) {
    return this.#llamar('sendMessage', {
      chat_id: chatId(cliente),
      text: String(cuerpo).slice(0, 4096),
      reply_markup: {
        inline_keyboard: opciones.map((o) => [{ text: o.titulo.slice(0, 64), callback_data: recortarBytes(o.id, 64) }]),
      },
    });
  }

  /** Modo webhook: registra la dirección pública y el secreto en Telegram. */
  registrarWebhook(url) {
    if (!this.secreto) throw new Error('Falta TELEGRAM_SECRETO para el modo webhook');
    return this.#llamar('setWebhook', {
      url, secret_token: this.secreto, allowed_updates: ['message', 'callback_query'], drop_pending_updates: true,
    });
  }

  /**
   * Modo sondeo: pide mensajes nuevos en un ciclo hasta que se aborte la señal.
   * @param {{alMensaje: (msg) => void, senal?: AbortSignal, espera_s?: number}} opciones
   */
  async escuchar({ alMensaje, senal, espera_s = 25 }) {
    // Sondeo y webhook no conviven: se quita un webhook anterior, si lo hubiera.
    await this.#llamar('deleteWebhook', { drop_pending_updates: false })
      .catch((err) => console.error('Telegram: no se pudo quitar el webhook:', err.message));
    let desde = 0;
    while (!senal?.aborted) {
      let updates;
      try {
        updates = await this.#llamar('getUpdates', {
          offset: desde, timeout: espera_s, allowed_updates: ['message', 'callback_query'],
        }, senal);
      } catch (err) {
        if (senal?.aborted) break;
        console.error('Telegram: error al pedir mensajes:', err.message);
        await this.espera(5000);
        continue;
      }
      for (const u of updates ?? []) {
        desde = Math.max(desde, u.update_id + 1);
        for (const msg of this.leerMensajes(u)) alMensaje(msg);
      }
    }
  }

  async #llamar(metodo, datos, senal) {
    let res;
    try {
      res = await this.fetchFn(`${API}/bot${this.token}/${metodo}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(datos),
        signal: senal,
      });
    } catch (err) {
      // El mensaje original puede incluir la URL, que lleva el token.
      if (err?.name === 'AbortError') throw err;
      throw new Error(`Telegram no respondió (${metodo})`);
    }
    const cuerpo = await res.json().catch(() => ({}));
    if (!res.ok || cuerpo.ok !== true) {
      // Solo el código: la descripción puede repetir datos del cliente.
      throw new Error(`Telegram respondió ${res.status} en ${metodo} (código ${cuerpo?.error_code ?? 'desconocido'})`);
    }
    return cuerpo.result;
  }
}

function chatId(cliente) {
  return String(cliente).startsWith(PREFIJO) ? String(cliente).slice(PREFIJO.length) : String(cliente);
}

/** Comandos de Telegram a lo que entiende el router: "/start EN" -> "#EN". */
function traducirComando(texto) {
  const t = texto.trim();
  const inicio = t.match(/^\/start(?:@\w+)?(?:\s+(\w+))?$/i);
  if (inicio) return inicio[1] ? `#${inicio[1]}` : 'hola';
  if (/^\/(menu|inicio)(?:@\w+)?$/i.test(t)) return 'menu';
  if (/^\/persona(?:@\w+)?$/i.test(t)) return 'persona';
  return texto;
}

function recortarBytes(texto, maximo) {
  let s = String(texto);
  while (Buffer.byteLength(s, 'utf8') > maximo) s = s.slice(0, -1);
  return s;
}
