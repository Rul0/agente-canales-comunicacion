// Varias conexiones a la vez (por ejemplo Telegram para pruebas y WhatsApp).
// Cada cliente lleva el prefijo de su canal ("tg:123"); los de WhatsApp van sin
// prefijo. El router envía por esta clase y ella elige el canal correcto.
export class ConexionMultiple {
  constructor(conexiones) {
    if (!conexiones?.length) throw new Error('No hay ninguna conexión configurada');
    this.conexiones = conexiones;
  }

  canalDe(cliente) {
    const c = String(cliente);
    return this.conexiones.find((x) => x.prefijo && c.startsWith(x.prefijo))
      ?? this.conexiones.find((x) => !x.prefijo)
      ?? null;
  }

  #canal(cliente) {
    const canal = this.canalDe(cliente);
    if (!canal) throw new Error('No hay conexión para este cliente');
    return canal;
  }

  enviarTexto(cliente, texto) { return this.#canal(cliente).enviarTexto(cliente, texto); }
  enviarMenu(cliente, menu) { return this.#canal(cliente).enviarMenu(cliente, menu); }
}
