import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';

@Injectable()
export class CorreosService {
  private readonly logger = new Logger(CorreosService.name);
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

  // El correo es un efecto secundario, no la acción principal (crear una
  // empresa, guardar un diagnóstico): si el SMTP no está configurado o falla,
  // se registra el error y se sigue — nunca debe tumbar el flujo que lo llama.
  // "to" y "subject" quedan explícitos (en vez de leerlos de un
  // SendMailOptions genérico) para que el log sea siempre un string real.
  private async enviar(mensaje: {
    to: string;
    subject: string;
    text: string;
  }): Promise<void> {
    try {
      await this.transporter.sendMail(mensaje);
    } catch (error) {
      this.logger.warn(
        `No se pudo enviar el correo a ${mensaje.to} (asunto: "${mensaje.subject}"): ${error instanceof Error ? error.message : error}`,
      );
    }
  }

  async avisoFormularioCompletado(
    correoAdmin: string,
    empresaNombre: string,
  ): Promise<void> {
    if (!correoAdmin) {
      this.logger.warn(
        'ADMIN_EMAIL no está configurado — se omite el aviso de nueva empresa.',
      );
      return;
    }
    await this.enviar({
      to: correoAdmin,
      subject: `Nueva empresa registrada: ${empresaNombre}`,
      text: `${empresaNombre} completó el formulario de diagnóstico.`,
    });
  }

  async avisoEncuestaCompletada(
    correoCliente: string,
    empresaNombre: string,
  ): Promise<void> {
    await this.enviar({
      to: correoCliente,
      subject: 'Tu Informe Ejecutivo de PPT HR está listo',
      text: `Hola ${empresaNombre}, tu diagnóstico de madurez fue completado.`,
    });
  }

  // Se manda al iniciar el diagnóstico: si el usuario cierra la pestaña y
  // pierde el token, este correo es la única forma de retomar la encuesta
  // (no hay endpoint de "recuperar por RUT/correo").
  async avisoLinkContinuacion(
    correoCliente: string,
    empresaNombre: string,
    token: string,
  ): Promise<void> {
    const frontendUrl = this.configService.get<string>('app.frontendUrl');
    const link = `${frontendUrl}/encuesta/${token}`;
    await this.enviar({
      to: correoCliente,
      subject: 'Continúa tu Diagnóstico de Madurez — PPT HR',
      text: `Hola ${empresaNombre}, este es tu link para continuar tu diagnóstico donde lo dejaste:\n${link}\n\nGuárdalo, lo puedes usar cuando quieras.`,
    });
  }
}
