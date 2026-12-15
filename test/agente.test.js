import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Agente, promptDeSistema, ESQUEMA_RESPUESTA } from '../src/agente.js';

const ficha = JSON.parse(fs.readFileSync(new URL('../negocios/cotizador-impresiones.json', import.meta.url)));

function clienteFalso(respuesta) {
  const pedidos = [];
  return { pedidos, beta: { messages: { create: async (p) => { pedidos.push(p); return respuesta; } } } };
}

test('arma la solicitud con la ficha en sistema, caché, esquema y respaldo', async () => {
  const datos = { respuesta: 'Hola', derivar: false, motivo_derivacion: '', interes_compra: 'medio', datos_cliente: { nombre: '', empresa: '', correo: '', notas: '' } };
  const c = clienteFalso({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(datos) }], usage: {} });
  const r = await new Agente({ cliente: c }).responder(ficha, [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }], 'precio?');
  assert.equal(r.respuesta, 'Hola');
  const p = c.pedidos[0];
  assert.equal(p.model, 'claude-haiku-5-5');
  assert.equal(p.fallbacks, undefined, 'Haiku 5.5 no admite respaldo del servidor');
  assert.deepEqual(p.output_config.format, { type: 'json_schema', schema: ESQUEMA_RESPUESTA });
  assert.equal(p.system[0].cache_control.type, 'ephemeral');
  assert.equal(p.messages.at(-1).content, 'precio?');
  assert.match(p.system[0].text, /\$12\.990/);
  assert.match(p.system[0].text, /DEMOSTRACIÓN/);
});

test('Opus por ficha lleva el respaldo del servidor', async () => {
  const datos = { respuesta: 'Hola', derivar: false, motivo_derivacion: '', interes_compra: 'medio', datos_cliente: { nombre: '', empresa: '', correo: '', notas: '' } };
  const c = clienteFalso({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(datos) }], usage: {} });
  await new Agente({ cliente: c }).responder({ ...ficha, ia: { proveedor: 'anthropic', modelo: 'claude-opus-5-5' } }, [], 'hola');
  const p = c.pedidos[0];
  assert.equal(p.model, 'claude-opus-5-5');
  assert.equal(p.fallbacks, 'default');
  assert.deepEqual(p.betas, ['server-side-fallback-2026-07-01']);
});

test('una negativa o un JSON roto se convierten en derivación', async () => {
  for (const resp of [
    { stop_reason: 'refusal', content: [] },
    { stop_reason: 'end_turn', content: [{ type: 'text', text: 'no es json' }] },
    { stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"respuesta": "a' }] },
  ]) {
    const r = await new Agente({ cliente: clienteFalso(resp) }).responder(ficha, [], 'hola');
    assert.equal(r.derivar, true);
    assert.equal(r.respuesta, '');
  }
});

test('el prompt de sistema no cambia entre llamadas (para que funcione la caché)', () => {
  assert.equal(promptDeSistema(ficha), promptDeSistema(ficha));
  assert.doesNotMatch(promptDeSistema(ficha), /\d{4}-\d{2}-\d{2}T/);
});
