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
