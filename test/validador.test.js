import test from 'node:test';
import assert from 'node:assert/strict';
import { extraerMontos, validarRespuesta } from '../src/validador.js';

const ficha = {
  precios: [{ producto: 'A', precio_clp: 12990 }, { producto: 'B', precio_clp: 39990 }],
  reglas: { precio_minimo_clp: 12990, permite_descuentos: false, temas_prohibidos: ['política'] },
};

test('extrae montos en formatos chilenos', () => {
  assert.deepEqual(extraerMontos('Cuesta $12.990 o $ 39990').sort(), [12990, 39990]);
  assert.deepEqual(extraerMontos('Son 15 mil pesos'), [15000]);
  assert.deepEqual(extraerMontos('Te lo dejo en 9.990 CLP'), [9990]);
});

test('acepta precios publicados', () => {
  assert.equal(validarRespuesta('Las tarjetas cuestan $12.990.', ficha).ok, true);
});

test('bloquea un precio bajo el mínimo', () => {
  const r = validarRespuesta('Para ti, $9.990.', ficha);
  assert.equal(r.ok, false);
  assert.match(r.problemas[0], /bajo el mínimo/);
});

test('bloquea descuentos no autorizados y temas prohibidos', () => {
  assert.equal(validarRespuesta('Te hago un descuento.', ficha).ok, false);
  assert.equal(validarRespuesta('Hablemos de politica.', ficha).ok, false);
});

test('sin precios publicados no se acepta ningún monto', () => {
  const sinPrecios = { precios: [], reglas: {} };
  assert.equal(validarRespuesta('Cuesta $50.000', sinPrecios).ok, false);
  assert.equal(validarRespuesta('Te envío los precios por correo.', sinPrecios).ok, true);
});

test('bloquea respuestas vacías o demasiado largas', () => {
  assert.equal(validarRespuesta('', ficha).ok, false);
  assert.equal(validarRespuesta('a'.repeat(1000), ficha).ok, false);
});
