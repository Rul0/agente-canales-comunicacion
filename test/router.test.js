import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { armarMotor } from '../src/app.js';
import { ConexionConsola } from '../src/conexiones/consola.js';
import { dentroDeHorario } from '../src/router.js';

function preparar(respuestaAgente = {}) {
  const llamadas = [];
  const agente = {
    async responder(ficha, historial, mensaje) {
      llamadas.push({ ficha: ficha.id, historial: [...historial], mensaje });
      return { respuesta: 'Claro, te ayudo.', derivar: false, motivo_derivacion: '', interes_compra: 'bajo',
        datos_cliente: { nombre: '', empresa: '', correo: '', notas: '' }, ...respuestaAgente };
    },
  };
  const conexion = new ConexionConsola({ escribir: () => {} });
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'motor-'));
  const motor = armarMotor({ agente, conexion, dataDir });
  return { motor, conexion, llamadas };
}

test('primer mensaje sin negocio muestra el menú con los negocios encendidos', async () => {
  const { motor, conexion, llamadas } = preparar();
  await motor.router.procesar({ cliente: '1', texto: 'hola' });
  const menu = conexion.enviados.at(-1);
  assert.equal(menu.tipo, 'menu');
  assert.deepEqual(menu.opciones.map((o) => o.id).sort(), ['negocio:asistente-empresas', 'negocio:entre-novios']);
  assert.equal(llamadas.length, 0);
});

test('elegir en el menú saluda y luego responde con la ficha elegida', async () => {
  const { motor, conexion, llamadas } = preparar();
  await motor.router.procesar({ cliente: '1', opcionId: 'negocio:entre-novios', texto: 'Entre Novios' });
  assert.match(conexion.enviados.at(-1).texto, /Entre Novios/);
  await motor.router.procesar({ cliente: '1', texto: '¿Cómo funciona?' });
  assert.equal(llamadas[0].ficha, 'entre-novios');
  assert.equal(conexion.enviados.at(-1).texto, 'Claro, te ayudo.');
  await motor.router.procesar({ cliente: '1', texto: '¿Y la confirmación?' });
  assert.equal(llamadas[1].historial.length, 2);
});

test('el código del link entra directo al negocio', async () => {
  const { motor, conexion } = preparar();
  await motor.router.procesar({ cliente: '2', texto: 'Hola, vengo por el asistente #IA' });
  assert.equal(motor.sesiones.obtener('2').negocio, 'asistente-empresas');
  assert.equal(conexion.enviados.at(-1).tipo, 'texto');
});

test('un negocio apagado desaparece del menú y su código no entra', async () => {
  const { motor, conexion } = preparar();
  motor.estado.cambiar('entre-novios', false);
  await motor.router.procesar({ cliente: '3', texto: '#EN hola' });
  assert.notEqual(motor.sesiones.obtener('3').negocio, 'entre-novios');
  assert.equal(conexion.enviados.at(-1).tipo, 'texto'); // con un solo negocio encendido no hay menú
  assert.equal(motor.estado.negociosEncendidos().length, 1);
});

test('apagar un negocio a mitad de conversación lo saca de la conversación', async () => {
  const { motor, conexion, llamadas } = preparar();
  await motor.router.procesar({ cliente: '4', opcionId: 'negocio:entre-novios' });
  motor.estado.cambiar('entre-novios', false);
  await motor.router.procesar({ cliente: '4', texto: 'precio?' });
  assert.equal(llamadas.length, 0);
  assert.ok(conexion.enviados.some((e) => /no está disponible/.test(e.texto ?? '')));
  assert.equal(motor.sesiones.obtener('4').negocio, 'asistente-empresas'); // queda en el único encendido
});

test('motor apagado responde el mensaje de fuera de servicio', async () => {
  const { motor, conexion, llamadas } = preparar();
  motor.estado.cambiarMotor(false);
  await motor.router.procesar({ cliente: '5', texto: 'hola' });
  assert.match(conexion.enviados.at(-1).texto, /no estamos atendiendo/);
  assert.equal(llamadas.length, 0);
});

test('pedir una persona avisa, responde y pausa el asistente en ese chat', async () => {
  const { motor, conexion, llamadas } = preparar();
  await motor.router.procesar({ cliente: '6', opcionId: 'negocio:entre-novios' });
  await motor.router.procesar({ cliente: '6', texto: 'Quiero hablar con una persona' });
  assert.match(conexion.enviados.at(-1).texto, /persona del equipo/);
  assert.equal(motor.avisos.ultimos(1)[0].tipo, 'derivacion');
  const antes = conexion.enviados.length;
  await motor.router.procesar({ cliente: '6', texto: '¿hola?' });
  assert.equal(conexion.enviados.length, antes); // pausado: no responde
  assert.equal(llamadas.length, 0);
  await motor.router.procesar({ cliente: '6', texto: 'Menú' }); // "menú" reactiva
  assert.equal(conexion.enviados.at(-1).tipo, 'menu');
});

test('una respuesta que rompe una regla se reemplaza y queda el aviso', async () => {
  const { motor, conexion } = preparar({ respuesta: 'Te lo dejo en $5.000 con descuento' });
  await motor.router.procesar({ cliente: '7', opcionId: 'negocio:entre-novios' });
  await motor.router.procesar({ cliente: '7', texto: '¿me haces precio?' });
  assert.match(conexion.enviados.at(-1).texto, /persona del equipo/);
  const tipos = motor.avisos.ultimos(5).map((a) => a.tipo);
  assert.ok(tipos.includes('respuesta_bloqueada'));
  assert.ok(tipos.includes('derivacion'));
});

test('si el modelo falla, el cliente recibe la respuesta segura', async () => {
  const { motor, conexion } = preparar();
  motor.router.agente = { responder: async () => { throw new Error('caída'); } };
  await motor.router.procesar({ cliente: '8', opcionId: 'negocio:entre-novios' });
  await motor.router.procesar({ cliente: '8', texto: 'hola' });
  assert.match(conexion.enviados.at(-1).texto, /persona del equipo/);
});

test('un interesado con datos genera un solo aviso', async () => {
  const { motor } = preparar({ interes_compra: 'alto', datos_cliente: { nombre: 'Ana', empresa: 'Casas Sur', correo: '', notas: '' } });
  await motor.router.procesar({ cliente: '9', opcionId: 'negocio:asistente-empresas' });
  await motor.router.procesar({ cliente: '9', texto: 'Me interesa, soy Ana de Casas Sur' });
  await motor.router.procesar({ cliente: '9', texto: '¿cuándo parte la demo?' });
  assert.equal(motor.avisos.ultimos(10).filter((a) => a.tipo === 'interesado').length, 1);
});

test('mensajes que no son texto reciben una explicación', async () => {
  const { motor, conexion } = preparar();
  await motor.router.procesar({ cliente: '10', texto: '' });
  assert.match(conexion.enviados.at(-1).texto, /solo puedo leer mensajes de texto/);
});

test('horario del asistente según zona horaria de Chile', () => {
  const horario = { zona: 'America/Santiago', dias: [1, 2, 3, 4, 5], desde: '09:00', hasta: '18:00' };
  assert.equal(dentroDeHorario(horario, new Date('2026-12-14T15:00:00Z')), true); // lunes 12:00 en Chile
  assert.equal(dentroDeHorario(horario, new Date('2026-12-13T15:00:00Z')), false); // domingo
  assert.equal(dentroDeHorario(horario, new Date('2026-12-14T23:00:00Z')), false); // lunes 20:00
  assert.equal(dentroDeHorario(undefined, new Date()), true);
});
