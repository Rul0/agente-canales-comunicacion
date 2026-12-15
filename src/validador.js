// Revisión en código de cada respuesta antes de enviarla. Es la barrera dura:
// aunque el modelo se equivoque o un cliente intente manipularlo, una respuesta
// que rompe una regla de la ficha no sale.
import { normalizar } from './util.js';

// Montos en pesos: "$12.990", "$ 15000", "12.990 pesos", "15.000 CLP", "15 mil pesos".
const PATRONES_MONTO = [
  /\$\s?(\d{1,3}(?:[.\s]\d{3})+|\d+)(?:\s?(mil|lucas))?/gi,
  /(\d{1,3}(?:[.\s]\d{3})+|\d+)\s?(mil|lucas)?\s?(?:pesos|clp)\b/gi,
];

export function extraerMontos(texto) {
  const montos = [];
  for (const patron of PATRONES_MONTO) {
    for (const m of String(texto).matchAll(patron)) {
      let valor = Number(m[1].replace(/[.\s]/g, ''));
      if (m[2]) valor *= 1000;
      if (Number.isFinite(valor)) montos.push(valor);
    }
  }
  return [...new Set(montos)];
}

const PALABRAS_DESCUENTO = ['descuento', 'rebaja', '% off', 'gratis', 'regalo', '2x1', 'oferta especial'];

/**
 * @returns {{ok: boolean, problemas: string[]}}
 */
export function validarRespuesta(texto, ficha) {
  const problemas = [];
  const reglas = ficha.reglas ?? {};
  const n = normalizar(texto);

  // 1. Nunca un precio bajo el mínimo publicado.
  const minimo = reglas.precio_minimo_clp;
  const permitidos = new Set((ficha.precios ?? []).map((p) => p.precio_clp));
  for (const extra of reglas.montos_permitidos_clp ?? []) permitidos.add(extra);
  const sinPrecios = permitidos.size === 0 && typeof minimo !== 'number';
  if (sinPrecios) {
    // Sin precios publicados, el asistente no debe dar ningún monto.
    for (const monto of extraerMontos(texto)) problemas.push(`monto ${monto} sin precios publicados en la ficha`);
  } else if (typeof minimo === 'number') {
    for (const monto of extraerMontos(texto)) {
      if (monto < minimo && !permitidos.has(monto)) {
        problemas.push(`monto ${monto} bajo el mínimo ${minimo}`);
      }
    }
  }

  // 2. Descuentos solo si la ficha los permite.
  if (reglas.permite_descuentos !== true) {
    for (const palabra of PALABRAS_DESCUENTO) {
      if (n.includes(normalizar(palabra))) problemas.push(`menciona "${palabra}" sin descuentos autorizados`);
    }
  }

  // 3. Temas prohibidos de la ficha.
  for (const tema of reglas.temas_prohibidos ?? []) {
    if (n.includes(normalizar(tema))) problemas.push(`tema prohibido: ${tema}`);
  }

  // 4. Largo razonable para WhatsApp (el límite técnico es 4096).
  const maximo = reglas.largo_maximo ?? 900;
  if (texto.length > maximo) problemas.push(`respuesta de ${texto.length} caracteres (máximo ${maximo})`);

  if (!texto.trim()) problemas.push('respuesta vacía');

  return { ok: problemas.length === 0, problemas };
}
