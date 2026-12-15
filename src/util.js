// Utilidades pequeñas compartidas.

/** Pasa a minúsculas y quita tildes, para comparar textos de clientes. */
export function normalizar(texto) {
  return String(texto ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim();
}

/** Formatea un monto en pesos chilenos: 12990 -> "$12.990". */
export function clp(monto) {
  return '$' + Math.round(monto).toLocaleString('es-CL');
}
