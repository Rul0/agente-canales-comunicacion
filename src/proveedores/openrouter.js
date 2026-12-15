// Proveedor de IA: OpenRouter (API compatible con OpenAI que da acceso a
// modelos de Anthropic, Google, OpenAI y otros con una sola clave).
// Sin dependencias: usa fetch. Los modelos se nombran "proveedor/modelo",
// por ejemplo "anthropic/claude-haiku-5.5".

const URL_OPENROUTER = 'https://openrouter.ai/api/v1/chat/completions';

export class ProveedorOpenRouter {
  nombre = 'openrouter';

  /** @param {{ clave: string, modelo?: string, esfuerzo?: string, fetchFn?: Function, titulo?: string }} opciones */
  constructor({ clave, modelo = 'anthropic/claude-haiku-5.5', esfuerzo = 'low', fetchFn = globalThis.fetch, titulo = 'Agente canales' }) {
    if (!clave) throw new Error('Falta OPENROUTER_API_KEY');
    this.clave = clave;
    this.modelo = modelo;
    this.esfuerzo = esfuerzo;
    this.fetch = fetchFn;
    this.titulo = titulo;
  }

  async generar({ sistema, mensajes, esquema, modelo }) {
    const m = modelo || this.modelo;
    const res = await this.fetch(URL_OPENROUTER, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.clave}`,
        'content-type': 'application/json',
        'x-title': this.titulo,
      },
      body: JSON.stringify({
        model: m,
        max_tokens: 4000,
        reasoning: { effort: this.esfuerzo },
        response_format: { type: 'json_schema', json_schema: { name: 'respuesta', strict: true, schema: esquema } },
        messages: [{ role: 'system', content: sistema }, ...mensajes],
      }),
    });
    if (!res.ok) {
      // Nunca se incluye la clave; solo el estado y el mensaje del servicio.
      let detalle = '';
      try { detalle = (await res.json())?.error?.message ?? ''; } catch { /* sin cuerpo */ }
      throw new Error(`OpenRouter respondió ${res.status}${detalle ? `: ${detalle}` : ''}`);
    }
    const datos = await res.json();
    const opcion = datos.choices?.[0];
    if (!opcion) return { fin: 'rechazo', texto: '', modelo: m };
    if (opcion.finish_reason === 'content_filter') return { fin: 'rechazo', texto: '', modelo: m };
    if (opcion.finish_reason === 'length') return { fin: 'largo', texto: '', modelo: m };
    const contenido = opcion.message?.content;
    const texto = typeof contenido === 'string' ? contenido : Array.isArray(contenido) ? contenido.map((p) => p.text ?? '').join('') : '';
    return { fin: 'ok', texto, uso: datos.usage, modelo: datos.model || m };
  }
}
