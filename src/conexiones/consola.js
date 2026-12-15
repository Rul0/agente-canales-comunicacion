// Conexión de prueba: imprime en pantalla en vez de enviar por WhatsApp.
// Sirve para el simulador local y para las pruebas automáticas.
export class ConexionConsola {
  constructor({ escribir = (t) => console.log(t) } = {}) {
    this.escribir = escribir;
    this.enviados = [];
  }

  async enviarTexto(cliente, texto) {
    this.enviados.push({ cliente, tipo: 'texto', texto });
    this.escribir(`\n🤖 ${texto}\n`);
  }

  async enviarMenu(cliente, menu) {
    this.enviados.push({ cliente, tipo: 'menu', ...menu });
    const lineas = menu.opciones.map((o, i) => `  ${i + 1}. ${o.titulo} — ${o.descripcion}`);
    this.escribir(`\n🤖 ${menu.cuerpo}\n${lineas.join('\n')}\n  (escribe el número)\n`);
  }
}
