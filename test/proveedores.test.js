import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Agente, ESQUEMA_RESPUESTA } from '../src/agente.js';
import { ProveedorOpenRouter, proveedoresDisponibles, proveedorPorDefecto } from '../src/proveedores/index.js';
import { faltantes } from '../src/server.js';

const ficha = JSON.parse(fs.readFileSync(new URL('../negocios/cotizador-impresiones.json', import.meta.url)));
const datos = { respuesta: 'Hola', derivar: false, motivo_derivacion: '', interes_compra: 'bajo', datos_cliente: { nombre: '', empresa: '', correo: '', notas: '' } };

function fetchFalso(respuesta, estado = 200) {
  const pedidos = [];
  const fn = async (url, opciones) => {
    pedidos.push({ url, opciones, cuerpo: JSON.parse(opciones.body) });
    return { ok: estado < 400, status: estado, json: async () => respuesta };
  };
  return { fn, pedidos };
}

test('OpenRouter: arma la solicitud compatible con OpenAI con esquema y modelo', async () => {
  const f = fetchFalso({ model: 'anthropic/claude-haiku-5.5', choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(datos) } }], usage: { total_tokens: 10 } });
  const p = new ProveedorOpenRouter({ clave: 'clave-de-prueba', fetchFn: f.fn });
  const r = await p.generar({ sistema: 'S', mensajes: [{ role: 'user', content: 'hola' }], esquema: ESQUEMA_RESPUESTA });
  assert.equal(r.fin, 'ok');
  assert.deepEqual(JSON.parse(r.texto), datos);
  const { url, opciones, cuerpo } = f.pedidos[0];
  assert.match(url, /openrouter\.ai\/api\/v1\/chat\/completions$/);
  assert.equal(opciones.headers.authorization, 'Bearer clave-de-prueba');
  assert.equal(cuerpo.model, 'anthropic/claude-haiku-5.5');
  assert.deepEqual(cuerpo.messages[0], { role: 'system', content: 'S' });
  assert.equal(cuerpo.response_format.type, 'json_schema');
  assert.deepEqual(cuerpo.response_format.json_schema.schema, ESQUEMA_RESPUESTA);
});

test('OpenRouter: filtro y largo se traducen; un error no expone la clave', async () => {
  for (const [motivo, fin] of [['content_filter', 'rechazo'], ['length', 'largo']]) {
    const p = new ProveedorOpenRouter({ clave: 'k', fetchFn: fetchFalso({ choices: [{ finish_reason: motivo, message: { content: '' } }] }).fn });
    assert.equal((await p.generar({ sistema: '', mensajes: [], esquema: {} })).fin, fin);
  }
  const p = new ProveedorOpenRouter({ clave: 'secreto-123', fetchFn: fetchFalso({ error: { message: 'sin saldo' } }, 402).fn });
  await assert.rejects(p.generar({ sistema: '', mensajes: [], esquema: {} }), (err) => /402: sin saldo/.test(err.message) && !err.message.includes('secreto-123'));
  assert.throws(() => new ProveedorOpenRouter({ clave: '' }), /OPENROUTER_API_KEY/);
});

test('la ficha elige proveedor y modelo; si ese proveedor no tiene clave, usa el por defecto', async () => {
  const usados = [];
  const falso = (nombre) => ({ generar: async (p) => { usados.push([nombre, p.modelo]); return { fin: 'ok', texto: JSON.stringify(datos), modelo: p.modelo || 'def' }; } });
  const agente = new Agente({ proveedores: { anthropic: falso('anthropic'), openrouter: falso('openrouter') }, porDefecto: 'anthropic' });
  const r1 = await agente.responder({ ...ficha, ia: { proveedor: 'openrouter', modelo: 'google/gemini-x' } }, [], 'hola');
  assert.equal(r1.proveedor, 'openrouter');
  await agente.responder(ficha, [], 'hola');
  const soloAnthropic = new Agente({ proveedores: { anthropic: falso('anthropic') } });
  const avisos = []; const warn = console.warn; console.warn = (m) => avisos.push(m);
  try { await soloAnthropic.responder({ ...ficha, ia: { proveedor: 'openrouter' } }, [], 'hola'); } finally { console.warn = warn; }
  assert.deepEqual(usados, [['openrouter', 'google/gemini-x'], ['anthropic', undefined], ['anthropic', undefined]]);
  assert.match(avisos[0], /no tiene clave/);
});

test('basta una de las dos claves de IA; IA_PROVEEDOR elige el por defecto', () => {
  const base = { TELEGRAM_TOKEN: 't' };
  assert.deepEqual(faltantes(base), ['ANTHROPIC_API_KEY o OPENROUTER_API_KEY']);
  assert.deepEqual(faltantes({ ...base, OPENROUTER_API_KEY: 'o' }), []);
  assert.deepEqual(proveedoresDisponibles({ ANTHROPIC_API_KEY: 'a', OPENROUTER_API_KEY: 'o' }), ['anthropic', 'openrouter']);
  assert.equal(proveedorPorDefecto({ ANTHROPIC_API_KEY: 'a', OPENROUTER_API_KEY: 'o' }), 'anthropic');
  assert.equal(proveedorPorDefecto({ ANTHROPIC_API_KEY: 'a', OPENROUTER_API_KEY: 'o', IA_PROVEEDOR: 'openrouter' }), 'openrouter');
  assert.equal(proveedorPorDefecto({ OPENROUTER_API_KEY: 'o', IA_PROVEEDOR: 'anthropic' }), 'openrouter');
  assert.equal(proveedorPorDefecto({}), null);
});
