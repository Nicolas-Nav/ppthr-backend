import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';

@Injectable()
export class CorreosService {
  private readonly transporter: nodemailer.Transporter;

  constructor(private readonly configService: ConfigService) {
    this.transporter = nodemailer.createTransport({
      host: this.configService.get<string>('SMTP_HOST'),
      port: this.configService.get<number>('SMTP_PORT'),
      auth: {
        user: this.configService.get<string>('SMTP_USER'),
        pass: this.configService.get<string>('SMTP_PASS'),
      },
    });
  }

  async avisoFormularioCompletado(
    correoAdmin: string,
    empresaNombre: string,
  ): Promise<nodemailer.SentMessageInfo> {
    return this.transporter.sendMail({
      to: correoAdmin,
      subject: `Nueva empresa registrada: ${empresaNombre}`,
      text: `${empresaNombre} completó el formulario de diagnóstico.`,
    });
  }

  async avisoEncuestaCompletada(
    correoCliente: string,
    empresaNombre: string,
  ): Promise<nodemailer.SentMessageInfo> {
    return this.transporter.sendMail({
      to: correoCliente,
      subject: 'Tu Informe Ejecutivo de PPT HR está listo',
      text: `Hola ${empresaNombre}, tu diagnóstico de madurez fue completado.`,
    });
  }
}
