import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ConexionMeta } from '../src/conexiones/meta.js';
import { crearServidor } from '../src/server.js';
import { armarMotor } from '../src/app.js';

const enviados = [];
const fetchFalso = async (url, op) => { enviados.push({ url, cuerpo: JSON.parse(op.body) }); return { ok: true, json: async () => ({}) }; };
const conexion = new ConexionMeta({ token: 't', phoneNumberId: '111', appSecret: 'secreto', verifyToken: 'verif', fetchFn: fetchFalso });

const aviso = (mensajes) => ({
  object: 'whatsapp_business_account',
  entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: '111' }, messages: mensajes } }] }],
});

test('lee texto y respuestas de lista desde el aviso de Meta', () => {
  const msgs = conexion.leerMensajes(aviso([
    { id: 'a', from: '569', type: 'text', text: { body: 'hola' } },
    { id: 'b', from: '569', type: 'interactive', interactive: { type: 'list_reply', list_reply: { id: 'negocio:x', title: 'X' } } },
    { id: 'c', from: '569', type: 'image', image: {} },
  ]));
  assert.deepEqual(msgs.map((m) => [m.texto, m.opcionId]), [['hola', ''], ['X', 'negocio:x'], ['', '']]);
});

test('ignora avisos de otro número', () => {
  const otro = aviso([{ id: 'a', from: '569', type: 'text', text: { body: 'hola' } }]);
  otro.entry[0].changes[0].value.metadata.phone_number_id = '999';
  assert.equal(conexion.leerMensajes(otro).length, 0);
});

test('envía el menú como lista interactiva con los límites de WhatsApp', async () => {
  enviados.length = 0;
  await conexion.enviarMenu('569', { cuerpo: 'Elige', boton: 'Ver negocios', opciones: [{ id: 'negocio:a', titulo: 'A', descripcion: 'desc' }] });
  const c = enviados[0].cuerpo;
  assert.match(enviados[0].url, /graph\.facebook\.com\/v25\.0\/111\/messages$/);
  assert.equal(c.type, 'interactive');
  assert.equal(c.interactive.action.sections[0].rows[0].id, 'negocio:a');
});

test('servidor: verifica el webhook, rechaza firmas falsas, procesa mensajes firmados y protege /admin', async () => {
  const agente = { responder: async () => ({ respuesta: 'ok', derivar: false, motivo_derivacion: '', interes_compra: 'bajo', datos_cliente: {} }) };
  const motor = armarMotor({ agente, conexion, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'srv-')) });
  const servidor = crearServidor({ motor, conexion, adminToken: 'admin123' });
  await new Promise((r) => servidor.listen(0, r));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  try {
    let r = await fetch(`${base}/webhook?hub.mode=subscribe&hub.verify_token=verif&hub.challenge=42`);
    assert.equal(await r.text(), '42');
    r = await fetch(`${base}/webhook?hub.mode=subscribe&hub.verify_token=malo&hub.challenge=42`);
    assert.equal(r.status, 403);

    const cuerpo = JSON.stringify(aviso([{ id: 'm1', from: '569', type: 'text', text: { body: 'hola' } }]));
    r = await fetch(`${base}/webhook`, { method: 'POST', body: cuerpo, headers: { 'x-hub-signature-256': 'sha256=00' } });
    assert.equal(r.status, 401);

    enviados.length = 0;
    const firma = 'sha256=' + crypto.createHmac('sha256', 'secreto').update(cuerpo).digest('hex');
    r = await fetch(`${base}/webhook`, { method: 'POST', body: cuerpo, headers: { 'x-hub-signature-256': firma } });
    assert.equal(r.status, 200);
    await fetch(`${base}/webhook`, { method: 'POST', body: cuerpo, headers: { 'x-hub-signature-256': firma } }); // duplicado
    await servidor.esperarColas();
    assert.equal(enviados.length, 1); // el duplicado no se responde dos veces
    assert.equal(enviados[0].cuerpo.type, 'interactive');

    r = await fetch(`${base}/admin/estado`);
    assert.equal(r.status, 401);
    r = await fetch(`${base}/admin/negocios/entre-novios/apagar`, { method: 'POST', headers: { authorization: 'Bearer admin123' } });
    const estado = await r.json();
    assert.equal(estado.negocios.find((n) => n.id === 'entre-novios').encendido, false);
  } finally {
    servidor.close();
  }
});
