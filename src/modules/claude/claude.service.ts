import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Anthropic from '@anthropic-ai/sdk';
import {
  PROMPT_INFORME_EJECUTIVO,
  PROMPT_HOJA_RUTA,
  PROMPT_CARTA_GANTT,
} from './claude.prompts';

export type TipoPromptInforme = 'EJECUTIVO' | 'HOJA_RUTA' | 'GANTT';

@Injectable()
export class ClaudeService {
  private readonly client: Anthropic;

  constructor(private readonly configService: ConfigService) {
    this.client = new Anthropic({
      apiKey: this.configService.get<string>('CLAUDE_API_KEY'),
    });
  }

  async generarInforme(
    tipo: TipoPromptInforme,
    datosDiagnostico: Record<string, unknown>,
  ) {
    const response = await this.client.messages.create({
      model: 'claude-sonnet-5',
      // 4000 se quedaba corto: el "pensamiento" del modelo ya consume ~1800-2000
      // de esos tokens, y lo que sobraba no alcanzaba para el JSON completo del
      // informe (Claude cortaba a mitad de una string y JSON.parse fallaba).
      // Verificado con un diagnóstico real (170): stop_reason "max_tokens".
      max_tokens: 16000,
      system: this.getPromptSistema(tipo),
      messages: [
        {
          role: 'user',
          content: `Datos del diagnóstico en JSON:\n${JSON.stringify(datosDiagnostico)}`,
        },
      ],
    });
    return response;
  }

  // Claude devuelve el contenido como un bloque "text" dentro de content[];
  // este helper lo extrae de forma segura (usado por Informes y Marco Estratégico).
  extraerTexto(response: Anthropic.Message): string {
    const bloqueTexto = response.content.find(
      (bloque): bloque is Anthropic.TextBlock => bloque.type === 'text',
    );
    if (!bloqueTexto) {
      throw new Error('Claude no devolvió contenido de texto');
    }
    return bloqueTexto.text;
  }

  /**
   * Parsea el JSON de un informe tolerando los dos deslices típicos del modelo,
   * que si no botan la generación entera (visto en producción: un informe real
   * falló con `stop_reason=end_turn` y "Unexpected token ']'" por una coma de
   * más antes del cierre):
   *  1. envolver el JSON en un bloque ```json … ```
   *  2. dejar una coma colgando antes de `}` o `]`
   *
   * Las comas se limpian recorriendo el texto y respetando las comillas, no con
   * un reemplazo a lo bruto: una narrativa puede contener ",]" dentro de un
   * string y no hay que tocarlo.
   */
  parsearJsonInforme<T>(texto: string): T {
    const intentos = [texto, quitarCercaDeCodigo(texto)].map((t) => t.trim());
    for (const intento of [...intentos, quitarComasColgantes(intentos[1])]) {
      try {
        return JSON.parse(intento) as T;
      } catch {
        // sigue con la siguiente variante
      }
    }
    // Si ninguna funcionó, que reviente con el error real del texto original.
    return JSON.parse(texto) as T;
  }

  private getPromptSistema(tipo: TipoPromptInforme): string {
    switch (tipo) {
      case 'EJECUTIVO':
        return PROMPT_INFORME_EJECUTIVO;
      case 'HOJA_RUTA':
        return PROMPT_HOJA_RUTA;
      case 'GANTT':
        return PROMPT_CARTA_GANTT;
    }
  }
}

/** Saca el ```json … ``` con el que a veces envuelve la respuesta. */
function quitarCercaDeCodigo(texto: string): string {
  const cerca = texto.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  return cerca ? cerca[1] : texto;
}

/**
 * Quita las comas colgantes (`,` seguida de `}` o `]`). Recorre carácter a
 * carácter llevando la cuenta de si va dentro de un string (y de los escapes),
 * para no tocar una coma que sea parte del texto del informe.
 */
function quitarComasColgantes(texto: string): string {
  let salida = '';
  let dentroDeString = false;
  let escapado = false;

  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];

    if (dentroDeString) {
      salida += c;
      if (escapado) escapado = false;
      else if (c === '\\') escapado = true;
      else if (c === '"') dentroDeString = false;
      continue;
    }

    if (c === '"') {
      dentroDeString = true;
      salida += c;
      continue;
    }

    if (c === ',') {
      // Mira el siguiente carácter que no sea espacio: si cierra, sobra la coma.
      let j = i + 1;
      while (j < texto.length && /\s/.test(texto[j])) j++;
      if (texto[j] === '}' || texto[j] === ']') continue;
    }

    salida += c;
  }

  return salida;
}
