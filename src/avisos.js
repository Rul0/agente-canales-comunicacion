// Avisos para la persona a cargo: derivaciones, interesados y respuestas
// bloqueadas. Se guardan en un archivo y, si hay AVISOS_WEBHOOK_URL, se envían
// por POST (sirve para un bot de Telegram, un correo vía Make, etc.).
import fs from 'node:fs';
import path from 'node:path';

export class Avisos {
  constructor(archivo, { webhookUrl = '', fetchFn = globalThis.fetch } = {}) {
    this.archivo = archivo;
    this.webhookUrl = webhookUrl;
    this.fetchFn = fetchFn;
  }

  async registrar(aviso) {
    const registro = { fecha: new Date().toISOString(), ...aviso };
    if (this.archivo) {
      fs.mkdirSync(path.dirname(this.archivo), { recursive: true });
      fs.appendFileSync(this.archivo, JSON.stringify(registro) + '\n');
    }
    if (this.webhookUrl) {
      try {
        await this.fetchFn(this.webhookUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(registro),
        });
      } catch (err) {
        console.error('No se pudo enviar el aviso al webhook:', err.message);
      }
    }
    return registro;
  }

  ultimos(cantidad = 50) {
    if (!this.archivo || !fs.existsSync(this.archivo)) return [];
    const lineas = fs.readFileSync(this.archivo, 'utf8').trim().split('\n').filter(Boolean);
    return lineas.slice(-cantidad).map((l) => JSON.parse(l));
  }
}
