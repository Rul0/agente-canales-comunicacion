import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ConexionTelegram } from '../src/conexiones/telegram.js';
import { ConexionMultiple } from '../src/conexiones/multiple.js';
import { ConexionConsola } from '../src/conexiones/consola.js';
import { armarMotor } from '../src/app.js';
import { crearServidor, canalesDesdeEntorno, entornoEfectivo, faltantes } from '../src/server.js';

function fetchGrabador(respuestas = {}) {
  const llamadas = [];
  const fn = async (url, opciones) => {
    const metodo = url.split('/').pop();
    llamadas.push({ url, metodo, datos: JSON.parse(opciones.body) });
    const r = typeof respuestas[metodo] === 'function' ? respuestas[metodo](llamadas) : respuestas[metodo];
    return { ok: true, status: 200, json: async () => r ?? { ok: true, result: true } };
  };
  fn.llamadas = llamadas;
  return fn;
}

const privado = (id, texto) => ({ update_id: id, message: { message_id: 1, chat: { id: 777, type: 'private' }, from: { id: 777, is_bot: false }, text: texto } });

test('telegram: lee texto, botones y comandos; ignora grupos y bots', () => {
  const tg = new ConexionTelegram({ token: 'T', fetchFn: fetchGrabador() });
  assert.deepEqual(tg.leerMensajes(privado(5, 'hola')), [{ id: 'tg:5', cliente: 'tg:777', texto: 'hola', opcionId: '', tipo: 'text' }]);
  assert.equal(tg.leerMensajes(privado(6, '/start EN'))[0].texto, '#EN');
  assert.equal(tg.leerMensajes(privado(7, '/start'))[0].texto, 'hola');
  assert.equal(tg.leerMensajes(privado(8, '/menu'))[0].texto, 'menu');

  const boton = tg.leerMensajes({ update_id: 9, callback_query: { id: 'cb1', data: 'negocio:entre-novios', message: { chat: { id: 777, type: 'private' } } } });
  assert.equal(boton[0].opcionId, 'negocio:entre-novios');
  assert.equal(boton[0].callbackId, 'cb1');

  const grupo = privado(10, 'hola'); grupo.message.chat.type = 'group';
  assert.equal(tg.leerMensajes(grupo).length, 0);
  const bot = privado(11, 'hola'); bot.message.from.is_bot = true;
  assert.equal(tg.leerMensajes(bot).length, 0);

  const foto = privado(12, undefined); delete foto.message.text; foto.message.photo = [{}];
  assert.equal(tg.leerMensajes(foto)[0].texto, '');
  assert.equal(tg.leerMensajes({}).length, 0);
});

test('telegram: envía texto y menú con botones, y confirma pulsaciones', async () => {
  const f = fetchGrabador();
  const tg = new ConexionTelegram({ token: 'T', fetchFn: f });
  await tg.enviarTexto('tg:777', 'Hola');
  await tg.enviarMenu('tg:777', { cuerpo: 'Elige', boton: 'Ver', opciones: [{ id: 'negocio:a', titulo: 'A', descripcion: 'x' }] });
  await tg.alRecibir({ callbackId: 'cb1' });
  await tg.alRecibir({});
  assert.deepEqual(f.llamadas.map((l) => l.metodo), ['sendMessage', 'sendMessage', 'answerCallbackQuery']);
  assert.equal(f.llamadas[0].datos.chat_id, '777');
  assert.deepEqual(f.llamadas[1].datos.reply_markup.inline_keyboard, [[{ text: 'A', callback_data: 'negocio:a' }]]);
});

test('telegram: los errores no muestran el token ni el detalle', async () => {
  const tg = new ConexionTelegram({
    token: 'SECRETO123',
    fetchFn: async () => ({ ok: false, status: 400, json: async () => ({ ok: false, error_code: 400, description: 'chat de Juan Pérez' }) }),
  });
  await assert.rejects(tg.enviarTexto('tg:1', 'x'), (err) => !err.message.includes('SECRETO123') && !err.message.includes('Juan') && err.message.includes('400'));
  const caido = new ConexionTelegram({ token: 'SECRETO123', fetchFn: async () => { throw new TypeError('fetch failed https://api.telegram.org/botSECRETO123/sendMessage'); } });
  await assert.rejects(caido.enviarTexto('tg:1', 'x'), (err) => !err.message.includes('SECRETO123'));
  assert.equal(JSON.stringify(tg).includes('SECRETO123'), false);
});

test('telegram: el secreto del webhook es obligatorio', () => {
  const sin = new ConexionTelegram({ token: 'T' });
  assert.equal(sin.firmaValida(Buffer.from('{}'), ''), false);
  assert.throws(() => sin.registrarWebhook('https://x/telegram/webhook'));
  const con = new ConexionTelegram({ token: 'T', secreto: 'abc' });
  assert.equal(con.firmaValida(null, 'abc'), true);
  assert.equal(con.firmaValida(null, 'abd'), false);
  assert.equal(con.firmaValida(null, undefined), false);
});

test('telegram: modo sondeo entrega mensajes y avanza el offset', async () => {
  const control = new AbortController();
  const f = fetchGrabador({
    getUpdates: (llamadas) => {
      const n = llamadas.filter((l) => l.metodo === 'getUpdates').length;
      if (n === 1) return { ok: true, result: [privado(100, 'hola'), privado(101, 'menu')] };
      control.abort();
      return { ok: true, result: [] };
    },
  });
  const tg = new ConexionTelegram({ token: 'T', fetchFn: f });
  const recibidos = [];
  await tg.escuchar({ alMensaje: (m) => recibidos.push(m.texto), senal: control.signal, espera_s: 0 });
  assert.deepEqual(recibidos, ['hola', 'menu']);
  const pedidos = f.llamadas.filter((l) => l.metodo === 'getUpdates');
  assert.equal(pedidos[1].datos.offset, 102);
  assert.equal(f.llamadas[0].metodo, 'deleteWebhook');
});

test('varias conexiones: cada cliente sale por su canal', async () => {
  const wa = new ConexionConsola({ escribir: () => {} }); wa.prefijo = '';
  const tg = new ConexionConsola({ escribir: () => {} }); tg.prefijo = 'tg:';
  const multi = new ConexionMultiple([wa, tg]);
  await multi.enviarTexto('56911112222', 'a');
  await multi.enviarTexto('tg:9', 'b');
  assert.equal(wa.enviados[0].texto, 'a');
  assert.equal(tg.enviados[0].texto, 'b');
  assert.throws(() => new ConexionMultiple([]));
});

test('entorno: arma los canales que estén configurados', () => {
  assert.throws(() => canalesDesdeEntorno({}));
  assert.deepEqual(canalesDesdeEntorno({ TELEGRAM_TOKEN: 'x' }).map((c) => [c.nombre, c.modo]), [['telegram', 'sondeo']]);
  assert.throws(() => canalesDesdeEntorno({ TELEGRAM_TOKEN: 'x', TELEGRAM_MODO: 'webhook' }));
  const ambos = canalesDesdeEntorno({ TELEGRAM_TOKEN: 'x', META_TOKEN: 't', META_PHONE_NUMBER_ID: '1', META_APP_SECRET: 's', META_VERIFY_TOKEN: 'v' });
  assert.deepEqual(ambos.map((c) => c.nombre), ['meta', 'telegram']);
});

test('servidor: el webhook de Telegram exige el secreto y responde por Telegram', async () => {
  const f = fetchGrabador();
  const tg = new ConexionTelegram({ token: 'T', secreto: 'sec', fetchFn: f });
  const agente = { responder: async () => ({ respuesta: 'Hola desde la IA', derivar: false, interes_compra: 'ninguno', datos_cliente: {} }) };
  const motor = armarMotor({ agente, conexion: new ConexionMultiple([tg]), dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'tg-')) });
  const servidor = crearServidor({ motor, conexiones: [tg], adminToken: 'adm' });
  await new Promise((r) => servidor.listen(0, r));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  try {
    const cuerpo = JSON.stringify(privado(200, '/start EN'));
    let r = await fetch(`${base}/telegram/webhook`, { method: 'POST', body: cuerpo, headers: { 'x-telegram-bot-api-secret-token': 'malo' } });
    assert.equal(r.status, 401);
    r = await fetch(`${base}/telegram/webhook`, { method: 'POST', body: cuerpo, headers: { 'x-telegram-bot-api-secret-token': 'sec' } });
    assert.equal(r.status, 200);
    await servidor.esperarColas();
    const enviados = f.llamadas.filter((l) => l.metodo === 'sendMessage');
    assert.ok(enviados.length >= 1);
    assert.ok(enviados.every((l) => l.datos.chat_id === '777'));
    r = await fetch(`${base}/webhook`, { method: 'POST', body: '{}' });
    assert.equal(r.status, 404); // sin WhatsApp configurado no hay ruta de Meta
  } finally {
    servidor.close();
  }
});

test('telegram: lista de permitidos y comando /miid', async () => {
  const f = fetchGrabador();
  const tg = new ConexionTelegram({ token: 'T', permitidos: ['42'], fetchFn: f });
  assert.equal(tg.leerMensajes(privado(1, 'hola')).length, 0); // 777 no está permitido
  const ok = privado(2, 'hola'); ok.message.from.id = 42;
  assert.equal(tg.leerMensajes(ok).length, 1);
  const cb = { update_id: 3, callback_query: { id: 'c', data: 'negocio:a', from: { id: 777 }, message: { chat: { id: 777, type: 'private' } } } };
  assert.equal(tg.leerMensajes(cb).length, 0);
  const id = tg.leerMensajes(privado(4, '/miid'));
  assert.equal(id[0].soloCanal, true);
  await tg.alRecibir(id[0]);
  assert.match(f.llamadas.at(-1).datos.text, /777/);
});

test('sitio.json completa lo no secreto y el secreto del webhook se deriva del token', () => {
  const sitio = { TELEGRAM_MODO: 'webhook', URL_PUBLICA: 'https://ejemplo.test', ANTHROPIC_API_KEY: 'no-debe-usarse' };
  const e = entornoEfectivo({ TELEGRAM_TOKEN: '123:abc', ANTHROPIC_API_KEY: 'k' }, sitio);
  assert.equal(e.TELEGRAM_MODO, 'webhook');
  assert.equal(e.URL_PUBLICA, 'https://ejemplo.test');
  assert.equal(e.ANTHROPIC_API_KEY, 'k');
  assert.match(e.TELEGRAM_SECRETO, /^[a-f0-9]{64}$/);
  assert.deepEqual(faltantes(e), []);
  assert.equal(canalesDesdeEntorno(e)[0].modo, 'webhook');
  assert.equal(entornoEfectivo({ TELEGRAM_TOKEN: '123:abc', TELEGRAM_MODO: 'webhook', TELEGRAM_SECRETO: 'propio-secreto-largo-1' }).TELEGRAM_SECRETO, 'propio-secreto-largo-1');
  assert.equal(entornoEfectivo({ TELEGRAM_TOKEN: 'x' }, { ANTHROPIC_API_KEY: 'z' }).ANTHROPIC_API_KEY, undefined);
  assert.equal(entornoEfectivo({}, {}).TELEGRAM_SECRETO, undefined);
});
