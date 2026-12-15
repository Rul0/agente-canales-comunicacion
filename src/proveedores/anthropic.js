// Proveedor de IA: API de Claude directa (Anthropic).
// Usa salida JSON con esquema, caché del prompt de sistema y respaldo automático
// del servidor si el modelo declina por sus filtros de seguridad.

export class ProveedorAnthropic {
  nombre = 'anthropic';

  /** @param {{ cliente: object, modelo?: string, esfuerzo?: string }} opciones */
  constructor({ cliente, modelo = 'claude-opus-5-5', esfuerzo = 'low' }) {
    this.cliente = cliente;
    this.modelo = modelo;
    this.esfuerzo = esfuerzo;
  }

  static async crear({ modelo, esfuerzo } = {}) {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    return new ProveedorAnthropic({ cliente: new Anthropic(), modelo, esfuerzo });
  }

  /**
   * @returns {Promise<{ fin: 'ok'|'rechazo'|'largo', texto: string, uso?: object, modelo: string }>}
   */
  async generar({ sistema, mensajes, esquema, modelo }) {
    const m = modelo || this.modelo;
    const r = await this.cliente.beta.messages.create({
      model: m,
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: this.esfuerzo, format: { type: 'json_schema', schema: esquema } },
      system: [{ type: 'text', text: sistema, cache_control: { type: 'ephemeral' } }],
      messages: mensajes,
    });
    if (r.stop_reason === 'refusal') return { fin: 'rechazo', texto: '', modelo: m };
    if (r.stop_reason === 'max_tokens') return { fin: 'largo', texto: '', modelo: m };
    const texto = r.content.filter((b) => b.type === 'text').at(-1)?.text ?? '';
    return { fin: 'ok', texto, uso: r.usage, modelo: m };
  }
}
