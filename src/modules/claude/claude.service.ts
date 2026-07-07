import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Anthropic from '@anthropic-ai/sdk';
import {
  PROMPT_INFORME_EJECUTIVO,
  PROMPT_HOJA_RUTA,
  PROMPT_CARTA_GANTT,
  PROMPT_REVISION_MARCO_ESTRATEGICO,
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
      max_tokens: 4000,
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

  // Revisión de coherencia del Marco Estratégico — responde texto plano,
  // no JSON (ver el comentario de PROMPT_REVISION_MARCO_ESTRATEGICO).
  async revisarMarcoEstrategico(datosMarco: Record<string, unknown>) {
    const response = await this.client.messages.create({
      model: 'claude-sonnet-5',
      max_tokens: 1000,
      system: PROMPT_REVISION_MARCO_ESTRATEGICO,
      messages: [
        {
          role: 'user',
          content: `Marco Estratégico en JSON:\n${JSON.stringify(datosMarco)}`,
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
