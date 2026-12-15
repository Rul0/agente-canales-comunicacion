// Decide qué hacer con cada mensaje entrante: menú, cambio de negocio,
// derivación a persona, o respuesta del asistente del negocio elegido.
import { normalizar } from './util.js';
import { validarRespuesta } from './validador.js';

const PREFIJO_OPCION = 'negocio:';

export class Router {
  constructor({ fichas, estado, sesiones, agente, avisos, conexion, vitrina, ahora = () => new Date() }) {
    Object.assign(this, { fichas, estado, sesiones, agente, avisos, conexion, vitrina, ahora });
  }

  /** @param {{cliente: string, texto?: string, opcionId?: string}} msg */
  async procesar(msg) {
    try {
      await this.#procesar(msg);
    } finally {
      this.sesiones.guardar();
    }
  }

  async #procesar({ cliente, texto = '', opcionId = '' }) {
    const v = this.vitrina;
    if (!this.estado.motorEncendido()) return this.conexion.enviarTexto(cliente, v.mensaje_apagado);

    if (!texto.trim() && !opcionId) return this.conexion.enviarTexto(cliente, v.mensaje_solo_texto);

    const sesion = this.sesiones.obtener(cliente);
    const n = normalizar(texto);

    // Volver al menú.
    if (v.palabras_menu.some((p) => n === normalizar(p))) {
      sesion.negocio = null;
      sesion.pausado_hasta = 0;
      return this.enviarMenu(cliente);
    }

    // Elección desde el menú o por código en el link (ej. "#EN").
    const elegido = opcionId.startsWith(PREFIJO_OPCION)
      ? opcionId.slice(PREFIJO_OPCION.length)
      : this.negocioPorCodigo(texto);
    if (elegido) return this.elegir(cliente, elegido);

    // Conversación tomada por una persona: el asistente no interrumpe.
    if (this.sesiones.pausado(cliente)) return;

    // El cliente pide una persona.
    if (v.palabras_persona.some((p) => n.includes(normalizar(p)))) {
      await this.avisos.registrar({
        tipo: 'derivacion', negocio: sesion.negocio, cliente,
        motivo: 'el cliente pidió hablar con una persona', ultimos_mensajes: sesion.historial.slice(-6),
      });
      this.sesiones.pausar(cliente, v.horas_pausa_derivacion);
      return this.conexion.enviarTexto(cliente, v.mensaje_derivacion);
    }

    // Sin negocio elegido: si hay uno solo encendido, se usa; si no, menú.
    if (!sesion.negocio) {
      const encendidos = this.estado.negociosEncendidos();
      if (encendidos.length === 1) sesion.negocio = encendidos[0].id;
      else return this.enviarMenu(cliente);
    }

    const ficha = this.fichas.get(sesion.negocio);
    if (!ficha || !this.estado.encendido(ficha.id)) {
      sesion.negocio = null;
      await this.conexion.enviarTexto(cliente, v.mensaje_no_disponible);
      return this.enviarMenu(cliente);
    }

    if (!dentroDeHorario(ficha.horario_bot, this.ahora())) {
      await this.avisos.registrar({ tipo: 'fuera_de_horario', negocio: ficha.id, cliente, mensaje: texto });
      return this.conexion.enviarTexto(cliente, ficha.mensaje_fuera_de_horario ?? v.mensaje_derivacion);
    }

    await this.responderConAsistente(cliente, sesion, ficha, texto);
  }

  async responderConAsistente(cliente, sesion, ficha, texto) {
    const segura = ficha.respuesta_segura ?? this.vitrina.respuesta_segura;
    let resultado;
    try {
      resultado = await this.agente.responder(ficha, sesion.historial, texto);
    } catch (err) {
      console.error('Error al llamar al modelo:', err?.status ?? '', err?.message);
      resultado = { respuesta: '', derivar: true, motivo_derivacion: 'error técnico al generar la respuesta' };
    }

    let salida = resultado.respuesta;
    const revision = validarRespuesta(salida, ficha);
    if (!revision.ok) {
      if (salida) {
        await this.avisos.registrar({
          tipo: 'respuesta_bloqueada', negocio: ficha.id, cliente,
          problemas: revision.problemas, respuesta_bloqueada: salida, mensaje_cliente: texto,
        });
      }
      salida = segura;
      resultado.derivar = true;
      resultado.motivo_derivacion ||= 'respuesta bloqueada por las reglas del negocio';
    }

    await this.conexion.enviarTexto(cliente, salida);
    this.sesiones.agregarTurno(cliente, 'user', texto);
    this.sesiones.agregarTurno(cliente, 'assistant', salida);

    if (resultado.derivar) {
      await this.avisos.registrar({
        tipo: 'derivacion', negocio: ficha.id, cliente,
        motivo: resultado.motivo_derivacion, ultimos_mensajes: sesion.historial.slice(-6),
      });
    }
    const datos = resultado.datos_cliente ?? {};
    const tieneDatos = Boolean(datos.nombre || datos.correo || datos.empresa);
    if ((resultado.interes_compra === 'alto' || tieneDatos) && !sesion.interesado_avisado) {
      sesion.interesado_avisado = true;
      await this.avisos.registrar({
        tipo: 'interesado', negocio: ficha.id, cliente,
        interes: resultado.interes_compra, datos_cliente: datos,
      });
    }
  }

  async elegir(cliente, id) {
    const ficha = this.fichas.get(id);
    if (!ficha || !this.estado.encendido(id)) {
      await this.conexion.enviarTexto(cliente, this.vitrina.mensaje_no_disponible);
      return this.enviarMenu(cliente);
    }
    this.sesiones.elegirNegocio(cliente, id);
    const saludo = ficha.saludo ?? `Hola, soy el asistente virtual de ${ficha.nombre}. ¿En qué te puedo ayudar?`;
    const pie = this.estado.negociosEncendidos().length > 1 ? '\n\n(Para cambiar de negocio, escribe *menú*.)' : '';
    return this.conexion.enviarTexto(cliente, saludo + pie);
  }

  negocioPorCodigo(texto) {
    for (const ficha of this.fichas.values()) {
      if (!ficha.codigo) continue;
      const patron = new RegExp(`#${ficha.codigo}\\b`, 'i');
      if (patron.test(texto)) return ficha.id;
    }
    return null;
  }

  enviarMenu(cliente) {
    const encendidos = this.estado.negociosEncendidos();
    if (encendidos.length === 0) return this.conexion.enviarTexto(cliente, this.vitrina.mensaje_apagado);
    if (encendidos.length === 1) return this.elegir(cliente, encendidos[0].id); // un menú de una opción no aporta
    return this.conexion.enviarMenu(cliente, {
      cuerpo: this.vitrina.texto_menu,
      boton: this.vitrina.boton_menu,
      opciones: encendidos.slice(0, 10).map((f) => ({
        id: PREFIJO_OPCION + f.id,
        titulo: f.titulo_menu,
        descripcion: (f.descripcion_menu ?? f.descripcion).slice(0, 72),
      })),
    });
  }
}

/**
 * horario: { zona: "America/Santiago", dias: [1..7] (1 = lunes), desde: "09:00", hasta: "21:00" }
 * Sin horario, el asistente atiende siempre.
 */
export function dentroDeHorario(horario, fecha) {
  if (!horario) return true;
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: horario.zona ?? 'America/Santiago', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
    }).formatToParts(fecha).map((p) => [p.type, p.value]),
  );
  const dia = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(partes.weekday) + 1;
  if (horario.dias && !horario.dias.includes(dia)) return false;
  const hhmm = `${partes.hour === '24' ? '00' : partes.hour}:${partes.minute}`;
  return hhmm >= (horario.desde ?? '00:00') && hhmm < (horario.hasta ?? '24:00');
}
