// Arma el motor completo a partir de la configuración.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cargarFichas, Estado } from './negocios.js';
import { Sesiones } from './sesiones.js';
import { Avisos } from './avisos.js';
import { Router } from './router.js';

export const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function armarMotor({ agente, conexion, dataDir, webhookUrl = '' }) {
  const fichas = cargarFichas(path.join(RAIZ, 'negocios'));
  const vitrina = JSON.parse(fs.readFileSync(path.join(RAIZ, 'vitrina.json'), 'utf8'));
  const estado = new Estado(path.join(dataDir, 'estado.json'), fichas);
  const sesiones = new Sesiones(path.join(dataDir, 'sesiones.json'));
  const avisos = new Avisos(path.join(dataDir, 'avisos.jsonl'), { webhookUrl });
  const router = new Router({ fichas, estado, sesiones, agente, avisos, conexion, vitrina });
  return { fichas, vitrina, estado, sesiones, avisos, router };
}
