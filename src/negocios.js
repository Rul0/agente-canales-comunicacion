// Carga las fichas de negocio (una por archivo JSON en /negocios) y
// guarda el estado de encendido o apagado de cada una.
import fs from 'node:fs';
import path from 'node:path';

const CAMPOS_OBLIGATORIOS = ['id', 'nombre', 'titulo_menu', 'descripcion', 'contexto'];

export function cargarFichas(carpeta) {
  const fichas = new Map();
  for (const archivo of fs.readdirSync(carpeta).filter((f) => f.endsWith('.json')).sort()) {
    const ficha = JSON.parse(fs.readFileSync(path.join(carpeta, archivo), 'utf8'));
    for (const campo of CAMPOS_OBLIGATORIOS) {
      if (!ficha[campo]) throw new Error(`La ficha ${archivo} no tiene el campo "${campo}"`);
    }
    if (ficha.titulo_menu.length > 24) {
      throw new Error(`titulo_menu de ${ficha.id} supera 24 caracteres (límite de WhatsApp)`);
    }
    if (fichas.has(ficha.id)) throw new Error(`Id repetido: ${ficha.id}`);
    fichas.set(ficha.id, ficha);
  }
  return fichas;
}

/**
 * Estado de encendido. Se guarda en DATA_DIR/estado.json para que encender o
 * apagar un negocio no requiera tocar las fichas ni reiniciar el motor.
 * Un negocio sin entrada en estado.json usa "encendido_por_defecto" de su ficha.
 */
export class Estado {
  constructor(archivo, fichas) {
    this.archivo = archivo;
    this.fichas = fichas;
    this.datos = { motor_encendido: true, negocios: {} };
    if (fs.existsSync(archivo)) {
      this.datos = { ...this.datos, ...JSON.parse(fs.readFileSync(archivo, 'utf8')) };
    }
  }

  motorEncendido() {
    return this.datos.motor_encendido !== false;
  }

  encendido(id) {
    const ficha = this.fichas.get(id);
    if (!ficha) return false;
    const valor = this.datos.negocios[id];
    return valor === undefined ? ficha.encendido_por_defecto !== false : valor;
  }

  negociosEncendidos() {
    return [...this.fichas.values()].filter((f) => this.encendido(f.id));
  }

  cambiar(id, encendido) {
    if (!this.fichas.has(id)) throw new Error(`No existe el negocio ${id}`);
    this.datos.negocios[id] = Boolean(encendido);
    this.guardar();
  }

  cambiarMotor(encendido) {
    this.datos.motor_encendido = Boolean(encendido);
    this.guardar();
  }

  resumen() {
    return {
      motor_encendido: this.motorEncendido(),
      negocios: [...this.fichas.values()].map((f) => ({
        id: f.id,
        nombre: f.nombre,
        encendido: this.encendido(f.id),
        demostracion: Boolean(f.demostracion),
      })),
    };
  }

  guardar() {
    fs.mkdirSync(path.dirname(this.archivo), { recursive: true });
    fs.writeFileSync(this.archivo, JSON.stringify(this.datos, null, 2));
  }
}
