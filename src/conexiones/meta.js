// Conexión directa con la WhatsApp Cloud API de Meta (sin intermediarios).
// Interfaz común de toda conexión: leerMensajes(), enviarTexto(), enviarMenu().
// Para cambiar de proveedor (Kapso u otro) basta con escribir otra clase con
// la misma interfaz; el router y el resto del motor no cambian.
import crypto from 'node:crypto';

export class ConexionMeta {
  constructor({ token, phoneNumberId, appSecret, verifyToken, version = 'v25.0', fetchFn = globalThis.fetch }) {
    if (!token || !phoneNumberId || !appSecret || !verifyToken) {
      throw new Error('Faltan variables de Meta: META_TOKEN, META_PHONE_NUMBER_ID, META_APP_SECRET, META_VERIFY_TOKEN');
    }
    Object.assign(this, { token, phoneNumberId, appSecret, verifyToken, version, fetchFn });
    this.nombre = 'meta';
    this.prefijo = ''; // los clientes de WhatsApp quedan con su número, sin prefijo
    this.ruta = '/webhook';
    this.cabeceraFirma = 'x-hub-signature-256';
  }

  /** Verificación inicial del webhook (GET). Devuelve el challenge o null. */
  verificarSuscripcion(query) {
    const ok = query.get('hub.mode') === 'subscribe' && igualSeguro(query.get('hub.verify_token') ?? '', this.verifyToken);
    return ok ? query.get('hub.challenge') : null;
  }

  /** Confirma que el POST viene de Meta (firma HMAC con el App Secret). */
  firmaValida(cuerpoCrudo, cabecera) {
    if (!cabecera?.startsWith('sha256=')) return false;
    const esperada = crypto.createHmac('sha256', this.appSecret).update(cuerpoCrudo).digest('hex');
    return igualSeguro(cabecera.slice(7), esperada);
  }

  /** Convierte el aviso de Meta en mensajes simples: {id, cliente, texto, opcionId}. */
  leerMensajes(cuerpo) {
    const salida = [];
    if (cuerpo?.object !== 'whatsapp_business_account') return salida;
    for (const entrada of cuerpo.entry ?? []) {
      for (const cambio of entrada.changes ?? []) {
        if (cambio.field !== 'messages') continue;
        const valor = cambio.value ?? {};
        if (valor.metadata?.phone_number_id && valor.metadata.phone_number_id !== this.phoneNumberId) continue;
        for (const m of valor.messages ?? []) {
          const msg = { id: m.id, cliente: m.from, texto: '', opcionId: '', tipo: m.type };
          if (m.type === 'text') msg.texto = m.text?.body ?? '';
          else if (m.type === 'interactive') {
            const r = m.interactive?.list_reply ?? m.interactive?.button_reply ?? {};
            msg.opcionId = r.id ?? '';
            msg.texto = r.title ?? '';
          } else if (m.type === 'button') msg.texto = m.button?.text ?? '';
          salida.push(msg);
        }
      }
    }
    return salida;
  }

  enviarTexto(cliente, texto) {
    return this.#enviar({ to: cliente, type: 'text', text: { body: texto.slice(0, 4096), preview_url: false } });
  }

  enviarMenu(cliente, { cuerpo, boton, opciones }) {
    return this.#enviar({
      to: cliente,
      type: 'interactive',
      interactive: {
        type: 'list',
        body: { text: cuerpo.slice(0, 1024) },
        action: {
          button: boton.slice(0, 20),
          sections: [{
            title: 'Negocios',
            rows: opciones.map((o) => ({ id: o.id.slice(0, 200), title: o.titulo.slice(0, 24), description: o.descripcion.slice(0, 72) })),
          }],
        },
      },
    });
  }

  async #enviar(datos) {
    const url = `https://graph.facebook.com/${this.version}/${this.phoneNumberId}/messages`;
    const res = await this.fetchFn(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', ...datos }),
    });
    if (!res.ok) {
      // Solo el código de error de Meta: el detalle puede traer datos del cliente.
      const cuerpo = await res.json().catch(() => ({}));
      throw new Error(`Meta respondió ${res.status} (código ${cuerpo?.error?.code ?? 'desconocido'})`);
    }
    return res.json();
  }
}

export function igualSeguro(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
