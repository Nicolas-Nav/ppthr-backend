import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Anthropic from '@anthropic-ai/sdk';

export type TipoPromptInforme = 'EJECUTIVO' | 'HOJA_RUTA' | 'GANTT';

@Injectable()
export class ClaudeService {
  private readonly client: Anthropic;

  constructor(private readonly configService: ConfigService) {
    this.client = new Anthropic({
      apiKey: this.configService.get<string>('CLAUDE_API_KEY'),
    });
  }

  // TODO: reemplazar por los prompts reales del doc "Prompts_Generacion_Tres_Informes"
  async generarInforme(
    tipo: TipoPromptInforme,
    datosDiagnostico: Record<string, unknown>,
  ) {
    const response = await this.client.messages.create({
      model: 'claude-sonnet-5',
      max_tokens: 4000,
      system: this.getPromptSistema(tipo),
      messages: [{ role: 'user', content: JSON.stringify(datosDiagnostico) }],
    });
    return response;
  }

  private getPromptSistema(tipo: TipoPromptInforme): string {
    switch (tipo) {
      case 'EJECUTIVO':
        return 'Eres consultor senior de RR.HH. de PPT HR Solutions. Redactas un Informe Ejecutivo...';
      case 'HOJA_RUTA':
        return 'Eres consultor senior de RR.HH. de PPT HR Solutions. Construyes una Hoja de Ruta por etapas...';
      case 'GANTT':
        return 'Eres consultor senior de RR.HH. de PPT HR Solutions. Conviertes la hoja de ruta en una Carta Gantt operativa...';
    }
  }
}
