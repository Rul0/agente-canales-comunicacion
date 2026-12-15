// Chat de prueba en la terminal, sin WhatsApp.
//   npm run simular             -> usa Claude (ANTHROPIC_API_KEY o `ant auth login`) u OpenRouter (OPENROUTER_API_KEY)
//   npm run simular -- --sin-ia -> respuestas fijas, para probar menú y reglas sin costo
import readline from 'node:readline/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { armarMotor } from './app.js';
import { Agente } from './agente.js';
import { ConexionConsola } from './conexiones/consola.js';

const sinIa = process.argv.includes('--sin-ia');
const agente = sinIa
  ? { responder: async (ficha, _h, msg) => ({ respuesta: `[${ficha.nombre}] Recibí: "${msg}"`, derivar: false, motivo_derivacion: '', interes_compra: 'bajo', datos_cliente: {} }) }
  : await Agente.crear({ ...process.env, ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY || (process.env.OPENROUTER_API_KEY ? '' : 'perfil-local') });

const conexion = new ConexionConsola();
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'simulador-'));
const motor = armarMotor({ agente, conexion, dataDir });
const cliente = '56900000000';
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
console.log('Simulador del motor. Escribe como cliente; "salir" para terminar.');

while (true) {
  const texto = await rl.question('🧑 ');
  if (texto.trim().toLowerCase() === 'salir') break;
  const ultimo = conexion.enviados.at(-1);
  const num = Number(texto.trim());
  if (ultimo?.tipo === 'menu' && Number.isInteger(num) && ultimo.opciones[num - 1]) {
    await motor.router.procesar({ cliente, opcionId: ultimo.opciones[num - 1].id, texto: ultimo.opciones[num - 1].titulo });
  } else {
    await motor.router.procesar({ cliente, texto });
  }
  for (const a of motor.avisos.ultimos(1).filter((x) => Date.now() - Date.parse(x.fecha) < 2000)) {
    console.log(`   📣 aviso: ${a.tipo}${a.motivo ? ` (${a.motivo})` : ''}${a.problemas ? ` ${a.problemas.join('; ')}` : ''}`);
  }
}
rl.close();
