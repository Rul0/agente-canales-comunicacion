// Servidor HTTP: webhooks de cada canal (WhatsApp, Telegram) y panel mínimo de administración.
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { armarMotor, RAIZ } from './app.js';
import { Agente } from './agente.js';
import { ConexionMeta, igualSeguro } from './conexiones/meta.js';
import { ConexionTelegram } from './conexiones/telegram.js';
import { ConexionMultiple } from './conexiones/multiple.js';

const LIMITE_CUERPO = 1_000_000;

export function crearServidor({ motor, conexion, conexiones, adminToken }) {
  const canales = conexiones ?? [conexion];
  const porRuta = new Map(canales.map((c) => [c.ruta ?? '/webhook', c]));
  const vistos = new Set();
  const colas = new Map(); // un mensaje a la vez por cliente, en orden

  function encolar(msg) {
    if (vistos.has(msg.id)) return; // Meta y Telegram pueden reenviar el mismo aviso
    vistos.add(msg.id);
    const canal = canales.find((c) => c.prefijo && String(msg.cliente).startsWith(c.prefijo)) ?? canales[0];
    if (canal.alRecibir) Promise.resolve(canal.alRecibir(msg)).catch((err) => console.error('Error al confirmar:', err.message));
    if (msg.soloCanal) return; // lo resolvió el canal, no pasa por el asistente
    if (vistos.size > 5000) vistos.delete(vistos.values().next().value);
    const anterior = colas.get(msg.cliente) ?? Promise.resolve();
    const siguiente = anterior
      .then(() => motor.router.procesar(msg))
      .catch((err) => console.error('Error procesando mensaje:', err.message))
      .finally(() => { if (colas.get(msg.cliente) === siguiente) colas.delete(msg.cliente); });
    colas.set(msg.cliente, siguiente);
  }

  function esAdmin(req) {
    const cab = req.headers.authorization ?? '';
    return Boolean(adminToken) && cab.startsWith('Bearer ') && igualSeguro(cab.slice(7), adminToken);
  }

  const servidor = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const responder = (codigo, datos, tipo = 'application/json') => {
      res.writeHead(codigo, { 'content-type': tipo });
      res.end(tipo === 'application/json' ? JSON.stringify(datos) : String(datos));
    };

    try {
      if (req.method === 'GET' && url.pathname === '/salud') return responder(200, { ok: true, configurado: true });

      const canal = porRuta.get(url.pathname);
      if (canal) {
        if (req.method === 'GET' && canal.verificarSuscripcion) {
          const reto = canal.verificarSuscripcion(url.searchParams);
          return reto ? responder(200, reto, 'text/plain') : responder(403, { error: 'verificación fallida' });
        }
        if (req.method === 'POST') {
          const crudo = await leerCuerpo(req);
          if (!canal.firmaValida(crudo, req.headers[canal.cabeceraFirma ?? 'x-hub-signature-256'])) {
            return responder(401, { error: 'firma inválida' });
          }
          responder(200, { ok: true }); // contestar rápido; el canal reintenta si demoramos
          for (const msg of canal.leerMensajes(JSON.parse(crudo.toString('utf8')))) encolar(msg);
          return;
        }
      }

      if (url.pathname.startsWith('/admin/')) {
        if (!esAdmin(req)) return responder(401, { error: 'no autorizado' });
        const partes = url.pathname.split('/').filter(Boolean); // ['admin', ...]
        if (req.method === 'GET' && partes[1] === 'estado') return responder(200, motor.estado.resumen());
        if (req.method === 'GET' && partes[1] === 'avisos') {
          return responder(200, motor.avisos.ultimos(Number(url.searchParams.get('cantidad') ?? 50)));
        }
        if (req.method === 'POST' && partes[1] === 'motor' && ['encender', 'apagar'].includes(partes[2])) {
          motor.estado.cambiarMotor(partes[2] === 'encender');
          return responder(200, motor.estado.resumen());
        }
        if (req.method === 'POST' && partes[1] === 'negocios' && ['encender', 'apagar'].includes(partes[3])) {
          motor.estado.cambiar(partes[2], partes[3] === 'encender');
          return responder(200, motor.estado.resumen());
        }
      }
      return responder(404, { error: 'no encontrado' });
    } catch (err) {
      console.error('Error en la solicitud:', err.message);
      if (!res.headersSent) responder(400, { error: 'solicitud inválida' });
    }
  });
  servidor.esperarColas = () => Promise.all([...colas.values()]);
  servidor.encolar = encolar; // para el modo sondeo de Telegram
  return servidor;
}

function leerCuerpo(req) {
  return new Promise((resolve, reject) => {
    const trozos = [];
    let largo = 0;
    req.on('data', (t) => {
      largo += t.length;
      if (largo > LIMITE_CUERPO) { reject(new Error('cuerpo demasiado grande')); req.destroy(); return; }
      trozos.push(t);
    });
    req.on('end', () => resolve(Buffer.concat(trozos)));
    req.on('error', reject);
  });
}

/** Arma los canales según las variables que existan: WhatsApp (Meta), Telegram o ambos. */
export function canalesDesdeEntorno(e, fetchFn = globalThis.fetch) {
  const canales = [];
  if (e.META_TOKEN) {
    canales.push(new ConexionMeta({
      token: e.META_TOKEN, phoneNumberId: e.META_PHONE_NUMBER_ID, appSecret: e.META_APP_SECRET,
      verifyToken: e.META_VERIFY_TOKEN, version: e.META_GRAPH_VERSION || 'v25.0', fetchFn,
    }));
  }
  if (e.TELEGRAM_TOKEN) {
    const modo = (e.TELEGRAM_MODO || 'sondeo').toLowerCase();
    if (!['sondeo', 'webhook'].includes(modo)) throw new Error('TELEGRAM_MODO debe ser "sondeo" o "webhook"');
    if (modo === 'webhook' && !/^[A-Za-z0-9_-]{16,256}$/.test(e.TELEGRAM_SECRETO || '')) {
      throw new Error('El modo webhook de Telegram necesita TELEGRAM_SECRETO: de 16 a 256 letras, números, guion o guion bajo');
    }
    const permitidos = String(e.TELEGRAM_PERMITIDOS || '').split(',').map((x) => x.trim()).filter(Boolean);
    const tg = new ConexionTelegram({ token: e.TELEGRAM_TOKEN, secreto: e.TELEGRAM_SECRETO || '', permitidos, fetchFn });
    if (!permitidos.length) console.warn('TELEGRAM_PERMITIDOS vacío: cualquier persona puede escribirle al bot.');
    tg.modo = modo;
    canales.push(tg);
  }
  if (!canales.length) throw new Error('Configura al menos un canal: META_TOKEN (WhatsApp) o TELEGRAM_TOKEN (Telegram)');
  return canales;
}

/** Datos no secretos que el sitio puede traer en sitio.json; las variables de entorno mandan. */
const CLAVES_SITIO = ['TELEGRAM_MODO', 'URL_PUBLICA', 'CLAUDE_MODELO', 'CLAUDE_ESFUERZO', 'IA_PROVEEDOR', 'IA_ESFUERZO', 'OPENROUTER_MODELO', 'DATA_DIR', 'META_GRAPH_VERSION'];

/**
 * Une el entorno con los valores por defecto del sitio y, en modo webhook de Telegram,
 * deriva el secreto del webhook desde el token si no se cargó uno (solo quien tiene el token lo conoce).
 */
export function entornoEfectivo(env, sitio = {}) {
  const e = { ...env };
  for (const k of CLAVES_SITIO) if (!e[k] && typeof sitio[k] === 'string' && sitio[k]) e[k] = sitio[k];
  if (e.TELEGRAM_TOKEN && (e.TELEGRAM_MODO || '').toLowerCase() === 'webhook' && !e.TELEGRAM_SECRETO) {
    e.TELEGRAM_SECRETO = createHash('sha256').update(`webhook-telegram:${e.TELEGRAM_TOKEN}`).digest('hex');
  }
  return e;
}

function leerSitio() {
  try { return JSON.parse(fs.readFileSync(path.join(RAIZ, 'sitio.json'), 'utf8')); } catch { return {}; }
}

/** Qué variables faltan para arrancar (solo nombres, nunca valores). */
export function faltantes(e) {
  const falta = [];
  if (!e.ANTHROPIC_API_KEY && !e.OPENROUTER_API_KEY) falta.push('ANTHROPIC_API_KEY o OPENROUTER_API_KEY');
  if (!e.META_TOKEN && !e.TELEGRAM_TOKEN) falta.push('TELEGRAM_TOKEN o META_TOKEN');
  if (e.TELEGRAM_TOKEN && (e.TELEGRAM_MODO || '').toLowerCase() === 'webhook' && !e.TELEGRAM_SECRETO) falta.push('TELEGRAM_SECRETO');
  return falta;
}

/** Sin configuración, el sitio queda arriba y solo informa qué falta, sin atender mensajes. */
function esperarConfiguracion(falta, puerto) {
  http.createServer((req, res) => {
    const ok = req.method === 'GET' && new URL(req.url, 'http://localhost').pathname === '/salud';
    res.writeHead(ok ? 200 : 503, { 'content-type': 'application/json' });
    res.end(JSON.stringify(ok ? { ok: true, configurado: false, falta } : { error: 'motor sin configurar' }));
  }).listen(puerto, () => console.warn(`Motor sin configurar. Falta: ${falta.join(', ')}`));
}

export async function iniciar() {
  const e = entornoEfectivo(process.env, leerSitio());
  const falta = faltantes(e);
  if (falta.length) return esperarConfiguracion(falta, Number(e.PORT) || 3000);
  const canales = canalesDesdeEntorno(e);
  const agente = await Agente.crear(e);
  const motor = armarMotor({
    agente, conexion: new ConexionMultiple(canales),
    dataDir: path.resolve(RAIZ, e.DATA_DIR || 'data'), webhookUrl: e.AVISOS_WEBHOOK_URL,
  });
  if (!e.ADMIN_TOKEN) console.warn('ADMIN_TOKEN vacío: el panel /admin queda desactivado.');
  const puerto = Number(e.PORT) || 3000;
  const servidor = crearServidor({ motor, conexiones: canales, adminToken: e.ADMIN_TOKEN });
  servidor.listen(puerto, () => {
    const r = motor.estado.resumen();
    console.log(`Motor escuchando en el puerto ${puerto}. Canales: ${canales.map((c) => c.nombre).join(', ')}. IA: ${Object.keys(agente.proveedores).join(', ')} (por defecto ${agente.porDefecto}). Negocios encendidos: ${r.negocios.filter((n) => n.encendido).map((n) => n.id).join(', ') || 'ninguno'}`);
  });

  const tg = canales.find((c) => c.nombre === 'telegram');
  if (tg?.modo === 'sondeo') {
    tg.escuchar({ alMensaje: servidor.encolar }).catch((err) => console.error('Telegram se detuvo:', err.message));
  } else if (tg?.modo === 'webhook') {
    if (!e.URL_PUBLICA) throw new Error('El modo webhook de Telegram necesita URL_PUBLICA (https://tu-sitio)');
    await tg.registrarWebhook(new URL(tg.ruta, e.URL_PUBLICA).toString());
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  iniciar().catch((err) => { console.error(err.message); process.exit(1); });
}
