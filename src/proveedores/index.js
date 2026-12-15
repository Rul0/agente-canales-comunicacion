// Proveedores de IA intercambiables. Cada uno expone generar({ sistema, mensajes, esquema, modelo }).
// Se activan según las claves que existan en el entorno; la ficha de cada
// negocio puede elegir proveedor y modelo con "ia": { "proveedor": "...", "modelo": "..." }.
import { ProveedorAnthropic } from './anthropic.js';
import { ProveedorOpenRouter } from './openrouter.js';

export const NOMBRES = ['anthropic', 'openrouter'];

/** Qué proveedores se pueden activar con este entorno (solo nombres). */
export function proveedoresDisponibles(e) {
  const lista = [];
  if (e.ANTHROPIC_API_KEY) lista.push('anthropic');
  if (e.OPENROUTER_API_KEY) lista.push('openrouter');
  return lista;
}

/** Proveedor por defecto: IA_PROVEEDOR si tiene clave; si no, el primero disponible. */
export function proveedorPorDefecto(e) {
  const disp = proveedoresDisponibles(e);
  const pedido = (e.IA_PROVEEDOR || '').toLowerCase();
  if (pedido && disp.includes(pedido)) return pedido;
  return disp[0] ?? null;
}

export async function crearProveedores(e, { fetchFn } = {}) {
  const esfuerzo = e.IA_ESFUERZO || e.CLAUDE_ESFUERZO || 'low';
  const proveedores = {};
  for (const nombre of proveedoresDisponibles(e)) {
    if (nombre === 'anthropic') proveedores.anthropic = await ProveedorAnthropic.crear({ modelo: e.CLAUDE_MODELO || 'claude-haiku-5-5', esfuerzo });
    if (nombre === 'openrouter') proveedores.openrouter = new ProveedorOpenRouter({ clave: e.OPENROUTER_API_KEY, modelo: e.OPENROUTER_MODELO || 'anthropic/claude-haiku-5.5', esfuerzo, fetchFn });
  }
  return proveedores;
}

export { ProveedorAnthropic, ProveedorOpenRouter };
