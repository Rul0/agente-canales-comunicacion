// Estado de cada conversación: negocio elegido, historial corto y pausas.
// Se guarda en un archivo para sobrevivir reinicios. El historial se borra
// tras horas de inactividad (dato personal mínimo, Ley 21.719).
import fs from 'node:fs';
import path from 'node:path';

const HORA = 60 * 60 * 1000;

export class Sesiones {
  constructor(archivo, { horasInactividad = 24, maxTurnos = 20, ahora = () => Date.now() } = {}) {
    this.archivo = archivo;
    this.horasInactividad = horasInactividad;
    this.maxTurnos = maxTurnos;
    this.ahora = ahora;
    this.datos = {};
    if (archivo && fs.existsSync(archivo)) this.datos = JSON.parse(fs.readFileSync(archivo, 'utf8'));
  }

  obtener(cliente) {
    let s = this.datos[cliente];
    const t = this.ahora();
    if (!s || t - s.ultimo > this.horasInactividad * HORA) {
      s = { negocio: null, historial: [], pausado_hasta: 0, ultimo: t };
      this.datos[cliente] = s;
    }
    s.ultimo = t;
    return s;
  }

  elegirNegocio(cliente, negocio) {
    const s = this.obtener(cliente);
    s.negocio = negocio;
    s.historial = [];
    s.pausado_hasta = 0;
  }

  agregarTurno(cliente, rol, texto) {
    const s = this.obtener(cliente);
    s.historial.push({ role: rol, content: texto });
    // Mantener pares completos y que el primero sea del cliente.
    while (s.historial.length > this.maxTurnos * 2) s.historial.shift();
    while (s.historial.length && s.historial[0].role !== 'user') s.historial.shift();
  }

  pausar(cliente, horas) {
    this.obtener(cliente).pausado_hasta = this.ahora() + horas * HORA;
  }

  pausado(cliente) {
    return this.obtener(cliente).pausado_hasta > this.ahora();
  }

  limpiarVencidas() {
    const t = this.ahora();
    for (const [k, s] of Object.entries(this.datos)) {
      if (t - s.ultimo > this.horasInactividad * HORA) delete this.datos[k];
    }
  }

  guardar() {
    if (!this.archivo) return;
    this.limpiarVencidas();
    fs.mkdirSync(path.dirname(this.archivo), { recursive: true });
    fs.writeFileSync(this.archivo, JSON.stringify(this.datos));
  }
}
