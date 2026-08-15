import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';

// Paleta de marca: valores tomados 1:1 de los tokens de globals.css del
// frontend (no se inventan colores ni se usan los del HTML de referencia).
const NAVY = '#0c1a33'; // --navy-900 / --ink
const NAVY_800 = '#112444'; // --navy-800
const EMERALD = '#14a47a'; // --emerald-500
const EMERALD_700 = '#0c7d5b'; // --emerald-700
const PAPER = '#f7f9f8'; // --paper
const INK = '#0c1a33'; // --ink
const MUTED = '#7c8794'; // --muted
const LINE = '#dfe6e4'; // --line
const ONDARK_SOFT = '#a9b6c4'; // --ondark-soft

@Injectable()
export class CorreosService {
  private readonly logger = new Logger(CorreosService.name);
  private readonly transporter: nodemailer.Transporter;

  constructor(private readonly configService: ConfigService) {
    // El 465 es SSL desde el saludo (no STARTTLS como el 587), así que va
    // explícito: si se deja inferir y el puerto llega con un espacio o como
    // otro valor, nodemailer abre la conexión en claro contra un puerto que
    // solo habla TLS y el envío queda colgado hasta el timeout.
    const puerto = Number(this.configService.get('SMTP_PORT'));
    this.transporter = nodemailer.createTransport({
      host: this.configService.get<string>('SMTP_HOST'),
      port: puerto,
      secure: puerto === 465,
      // Sin estos timeouts, un servidor de correo caído (o que no responde el
      // saludo) deja a nodemailer esperando ~2 minutos con su valor por
      // defecto, y como el envío se espera dentro de la petición, el
      // formulario público se queda colgado ese rato. Un servidor sano
      // responde en milisegundos: si tarda 10 s, no va a llegar.
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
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
  /**
   * Manda un correo.
   *
   * Por defecto NO propaga el error: casi todos estos correos son avisos, y
   * perder una operación que ya se completó (un diagnóstico, una conversión a
   * cliente) porque el SMTP tosió sería mucho peor que no avisar.
   *
   * `critico: true` invierte eso para los correos SIN los cuales la operación
   * no tiene sentido. Hoy solo el código del segundo factor: si no llega, la
   * persona no puede entrar, y tragarse el fallo la dejaría mirando una
   * pantalla que le pide un código que nunca va a recibir.
   */
  private async enviar(
    mensaje: {
      to: string;
      subject: string;
      text: string;
      html: string;
      attachments?: {
        filename: string;
        content: Buffer;
        contentType: string;
      }[];
    },
    opciones?: { critico?: boolean },
  ): Promise<void> {
    try {
      await this.transporter.sendMail({
        from: this.configService.get<string>('SMTP_USER'),
        ...mensaje,
      });
    } catch (error) {
      this.logger.warn(
        `No se pudo enviar el correo a ${mensaje.to} (asunto: "${mensaje.subject}"): ${error instanceof Error ? error.message : error}`,
      );
      if (opciones?.critico) throw error;
    }
  }

  /**
   * Escapa texto que va dentro del HTML del correo.
   *
   * Los datos del formulario público (razón social, contacto, rubro) se
   * interpolaban tal cual: un `razonSocial` con etiquetas podía reescribir el
   * correo que recibe el administrador y meterle un enlace propio, con el
   * remitente y la marca legítimos de PPT HR. Phishing con la máxima
   * credibilidad contra la cuenta de más privilegio (hallazgo F-10).
   */
  private esc(valor: string | number | null | undefined): string {
    return String(valor ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Solo http(s) y mailto: evita que una url termine siendo `javascript:` en
  // el href de un botón.
  private urlSegura(url: string): string {
    return /^(https?:|mailto:)/i.test(url) ? url : '#';
  }

  // Plantilla HTML de marca, a prueba de clientes de correo (tablas + estilos
  // inline, sin fuentes web ni flexbox — Gmail/Outlook las descartan). Devuelve
  // el documento completo listo para el campo "html".
  //
  // OJO: `parrafos` se inserta como HTML a propósito (llevan <strong> de la
  // propia plantilla). Cualquier dato del usuario que se interpole ahí debe
  // pasar por this.esc() en el llamador.
  private plantilla(opts: {
    titulo: string;
    preheader: string;
    parrafos: string[];
    tabla?: { label: string; valor: string }[];
    cta?: { texto: string; url: string };
  }): string {
    const { titulo, preheader, parrafos, tabla, cta } = opts;
    const parrafosHtml = parrafos
      .map(
        (p) =>
          `<p style="margin:0 0 14px;color:${INK};font-size:15px;line-height:1.6;">${p}</p>`,
      )
      .join('');
    // Datos clave/valor (ej. ficha de una empresa recién creada): una fila de
    // tabla por dato, mismo look de "card" que el resto del correo.
    const tablaHtml = tabla?.length
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 18px;border:1px solid ${LINE};border-radius:12px;overflow:hidden;">
           ${tabla
             .map(
               (
                 fila,
                 i,
               ) => `<tr style="${i % 2 === 1 ? `background:${PAPER};` : ''}">
                 <td style="padding:10px 16px;font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.4px;color:${MUTED};white-space:nowrap;vertical-align:top;">${this.esc(fila.label)}</td>
                 <td style="padding:10px 16px;font-family:Arial,Helvetica,sans-serif;font-size:14px;color:${INK};">${this.esc(fila.valor)}</td>
               </tr>`,
             )
             .join('')}
         </table>`
      : '';
    const botonHtml = cta
      ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 4px;">
           <tr><td style="border-radius:10px;background:${EMERALD};">
             <a href="${this.urlSegura(cta.url)}" target="_blank"
                style="display:inline-block;padding:13px 26px;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:10px;">
               ${this.esc(cta.texto)}
             </a>
           </td></tr>
         </table>`
      : '';

    return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${this.esc(titulo)}</title></head>
<body style="margin:0;padding:0;background:${PAPER};-webkit-text-size-adjust:100%;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${this.esc(preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PAPER};padding:32px 12px;">
    <tr><td align="center">
      <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid ${LINE};font-family:Arial,Helvetica,sans-serif;">
        <!-- Header -->
        <tr><td style="background:${NAVY};padding:26px 32px 22px;">
          <div style="font-family:Arial,Helvetica,sans-serif;font-size:20px;font-weight:800;letter-spacing:.5px;color:#ffffff;">PPT<span style="color:${EMERALD};">HR</span></div>
          <div style="margin-top:3px;font-size:12px;letter-spacing:1.5px;text-transform:uppercase;color:${ONDARK_SOFT};">Diagnóstico de Madurez en RR.HH.</div>
        </td></tr>
        <tr><td style="height:3px;background:${EMERALD};line-height:3px;font-size:0;">&nbsp;</td></tr>
        <!-- Body -->
        <tr><td style="padding:30px 32px 26px;">
          <h1 style="margin:0 0 16px;font-family:Arial,Helvetica,sans-serif;font-size:20px;line-height:1.3;color:${NAVY_800};">${this.esc(titulo)}</h1>
          ${parrafosHtml}
          ${tablaHtml}
          ${botonHtml}
        </td></tr>
        <!-- Footer -->
        <tr><td style="padding:20px 32px 26px;border-top:1px solid ${LINE};">
          <p style="margin:0;font-size:12px;line-height:1.6;color:${MUTED};">
            Este es un correo automático de <span style="color:${EMERALD_700};font-weight:700;">PPT HR Solutions</span>.<br>
            <a href="https://ppthr.cl" target="_blank" style="color:${MUTED};text-decoration:underline;">ppthr.cl</a>
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
  }

  // Aviso al admin cuando una empresa completa el formulario de captación y
  // arranca su diagnóstico. Trae la misma ficha que mostraba el correo del
  // Motor anterior (empresa, RUT, contacto, tamaño, sector, rubro), pero con
  // el diseño de marca en vez de HTML plano.
  async avisoFormularioCompletado(
    correoAdmin: string,
    empresa: {
      id: number;
      razonSocial: string;
      rut: string;
      contacto: string;
      correo: string;
      telefono?: string | null;
      tamano: string;
      nTrabajadores: number;
      sector: string;
      rubro: string;
      createdAt: Date;
    },
  ): Promise<void> {
    if (!correoAdmin) {
      this.logger.warn(
        'ADMIN_EMAIL no está configurado: se omite el aviso de nueva empresa.',
      );
      return;
    }
    const frontendUrl = this.configService.get<string>('app.frontendUrl');
    const titulo = 'Un cliente inició su Diagnóstico de Madurez';
    const fecha = empresa.createdAt.toLocaleString('es-CL', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    await this.enviar({
      to: correoAdmin,
      subject: `Nueva empresa: ${empresa.razonSocial}`,
      text: `${empresa.razonSocial} (RUT ${empresa.rut}) completó el formulario y comenzó su diagnóstico. Contacto: ${empresa.contacto} · ${empresa.correo}${empresa.telefono ? ` · ${empresa.telefono}` : ''}. ${empresa.tamano}, ${empresa.nTrabajadores} trabajadores, ${empresa.sector} / ${empresa.rubro}. ${fecha}.`,
      html: this.plantilla({
        titulo,
        preheader: `${empresa.razonSocial} completó el formulario y comenzó su diagnóstico.`,
        parrafos: [
          `<strong>${this.esc(empresa.razonSocial)}</strong> completó el formulario y comenzó su diagnóstico de madurez. Aún no lo termina: recibirás otro correo cuando lo complete.`,
        ],
        tabla: [
          { label: 'Empresa', valor: empresa.razonSocial },
          { label: 'RUT', valor: empresa.rut },
          { label: 'Contacto', valor: empresa.contacto },
          { label: 'Correo', valor: empresa.correo },
          { label: 'Teléfono', valor: empresa.telefono || '—' },
          { label: 'Tamaño', valor: empresa.tamano },
          { label: 'Trabajadores', valor: String(empresa.nTrabajadores) },
          { label: 'Sector', valor: empresa.sector },
          { label: 'Rubro', valor: empresa.rubro },
          { label: 'Fecha', valor: fecha },
        ],
        cta: frontendUrl
          ? {
              texto: 'Ver ficha en el panel',
              url: `${frontendUrl}/empresas/${empresa.id}`,
            }
          : undefined,
      }),
    });
  }

  // Invitación de cuenta: link para que el cliente defina su contraseña.
  async invitacionCuenta(
    correo: string,
    nombre: string,
    empresaNombre: string,
    url: string,
  ): Promise<void> {
    const titulo = 'Activa tu cuenta en PPT HR Solutions';
    await this.enviar({
      to: correo,
      subject: 'Activa tu cuenta · PPT HR Solutions',
      text: `Hola ${nombre}, activa la cuenta de ${empresaNombre} definiendo tu contraseña: ${url}`,
      html: this.plantilla({
        titulo,
        preheader: `Define tu contraseña para acceder a la Suite de ${empresaNombre}.`,
        parrafos: [
          `Hola <strong>${this.esc(nombre)}</strong>,`,
          `Creamos la cuenta de <strong>${this.esc(empresaNombre)}</strong> en la Suite de PPT HR Solutions. Para acceder, define tu propia contraseña con el botón de abajo.`,
          'Por tu seguridad, solo tú conocerás la contraseña. El enlace vence en 7 días.',
        ],
        cta: { texto: 'Definir mi contraseña', url },
      }),
    });
  }

  /**
   * Segundo factor: código de acceso para una cuenta de administración.
   *
   * El código va en el cuerpo y NO como enlace: un enlace en el correo se
   * reenvía, se previsualiza y lo abren los escáneres automáticos de algunos
   * proveedores, que lo consumirían antes que la persona.
   */
  async codigoAcceso(
    correo: string,
    nombre: string,
    codigo: string,
    minutos: number,
  ): Promise<void> {
    const titulo = 'Tu código de acceso · PPT HR Solutions';
    await this.enviar(
      {
        to: correo,
        subject: `Código de acceso: ${codigo}`,
        text: `Hola ${nombre}, tu código de acceso es ${codigo}. Vence en ${minutos} minutos. Si no intentaste entrar, cambia tu contraseña.`,
        html: this.plantilla({
          titulo,
          preheader: `Tu código vence en ${minutos} minutos.`,
          parrafos: [
            `Hola <strong>${this.esc(nombre)}</strong>,`,
            'Alguien está iniciando sesión con tu cuenta de administración. Usa este código para completar el acceso:',
            `<div style="font-family:Arial,Helvetica,sans-serif;font-size:34px;font-weight:700;letter-spacing:10px;text-align:center;padding:18px 0;color:${NAVY_800};">${this.esc(codigo)}</div>`,
            `El código vence en <strong>${this.esc(minutos)} minutos</strong> y sirve una sola vez.`,
            'Si no fuiste tú, tu contraseña puede estar comprometida: cámbiala cuanto antes.',
          ],
        }),
      },
      // Sin este correo no hay acceso posible: el fallo tiene que llegar al
      // usuario, no quedarse en un warning del log.
      { critico: true },
    );
  }

  // Recuperar contraseña: link para que el cliente defina una contraseña
  // nueva. El enlace vence en 1h (ver UsuariosService.recuperar()).
  async recuperarPassword(
    correo: string,
    nombre: string,
    url: string,
  ): Promise<void> {
    const titulo = 'Recupera tu contraseña · PPT HR Solutions';
    await this.enviar({
      to: correo,
      subject: 'Recupera tu contraseña · PPT HR Solutions',
      text: `Hola ${nombre}, para definir una nueva contraseña entra a: ${url}`,
      html: this.plantilla({
        titulo,
        preheader: 'Define una nueva contraseña para tu cuenta.',
        parrafos: [
          `Hola <strong>${this.esc(nombre)}</strong>,`,
          'Recibimos una solicitud para restablecer la contraseña de tu cuenta. Si fuiste tú, define una nueva con el botón de abajo.',
          'Si no fuiste tú, ignora este correo: tu contraseña actual sigue funcionando. El enlace vence en 1 hora.',
        ],
        cta: { texto: 'Definir nueva contraseña', url },
      }),
    });
  }

  // Aviso al admin cuando un cliente solicita un plan/acompañamiento desde sus
  // resultados (botón "Solicitar plan"). Best-effort: no rompe la solicitud.
  async avisoSolicitudPlan(
    correoAdmin: string,
    empresaId: number,
    empresaNombre: string,
    tipoServicio: 'PLAN_ACCION' | 'ACOMPANAMIENTO',
    montoUf: number,
  ): Promise<void> {
    if (!correoAdmin) {
      this.logger.warn(
        'ADMIN_EMAIL no está configurado: se omite el aviso de solicitud.',
      );
      return;
    }
    const frontendUrl = this.configService.get<string>('app.frontendUrl');
    const servicio =
      tipoServicio === 'PLAN_ACCION' ? 'Plan de acción' : 'Acompañamiento';
    const titulo = 'Nueva solicitud de servicio';
    await this.enviar({
      to: correoAdmin,
      subject: `Nueva solicitud: ${servicio} · ${empresaNombre}`,
      text: `${empresaNombre} solicitó ${servicio} (${montoUf} UF) desde sus resultados.`,
      html: this.plantilla({
        titulo,
        preheader: `${empresaNombre} solicitó ${servicio}.`,
        parrafos: [
          `<strong>${this.esc(empresaNombre)}</strong> solicitó <strong>${this.esc(servicio)}</strong> (${this.esc(montoUf)} UF) desde la pantalla de resultados de su diagnóstico.`,
          'La solicitud quedó registrada en estado <strong>Solicitado</strong>. Revísala en el panel para confirmarla y coordinar el pago.',
        ],
        cta: frontendUrl
          ? {
              texto: 'Ver ficha en el panel',
              url: `${frontendUrl}/empresas/${empresaId}`,
            }
          : undefined,
      }),
    });
  }

  async avisoEncuestaCompletada(
    correoCliente: string,
    empresaNombre: string,
    adjunto?: { filename: string; content: Buffer; contentType: string },
    urlResultados?: string,
  ): Promise<void> {
    const titulo = 'Tu diagnóstico está completo';
    const conInforme = !!adjunto;
    await this.enviar({
      to: correoCliente,
      subject: conInforme
        ? 'Tu Informe Ejecutivo de PPT HR está listo'
        : 'Tu diagnóstico está completo · PPT HR',
      text: conInforme
        ? `Hola ${empresaNombre}, tu diagnóstico de madurez fue completado. Adjunto a este correo está tu Informe Ejecutivo en PDF.`
        : `Hola ${empresaNombre}, tu diagnóstico de madurez fue completado. Puedes ver tu diagnóstico completo en tu página de resultados; tu Informe Ejecutivo en PDF va a quedar disponible ahí para descargar apenas esté listo.`,
      html: this.plantilla({
        titulo,
        preheader: 'Completaste tu diagnóstico de madurez en RR.HH.',
        parrafos: [
          `Hola <strong>${this.esc(empresaNombre)}</strong>, ¡felicitaciones! Completaste tu Diagnóstico de Madurez en RR.HH.`,
          conInforme
            ? 'Adjunto a este correo encontrarás tu <strong>Informe Ejecutivo</strong> en PDF. También puedes verlo y descargarlo en tu página de resultados.'
            : 'Puedes ver tu diagnóstico completo en tu página de resultados. Tu <strong>Informe Ejecutivo</strong> en PDF va a quedar disponible ahí para descargar apenas esté listo.',
        ],
        cta: urlResultados
          ? { texto: 'Ir a mis resultados', url: urlResultados }
          : undefined,
      }),
      attachments: adjunto ? [adjunto] : undefined,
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
    // El token va en el FRAGMENTO (H-01): el navegador no manda al servidor lo
    // que va tras '#', así que no queda en los logs de petición.
    const link = `${frontendUrl}/encuesta#${token}`;
    const titulo = 'Continúa tu diagnóstico cuando quieras';
    await this.enviar({
      to: correoCliente,
      subject: 'Continúa tu Diagnóstico de Madurez · PPT HR',
      text: `Hola ${empresaNombre}, este es tu link para continuar tu diagnóstico donde lo dejaste:\n${link}\n\nGuárdalo, lo puedes usar cuando quieras.`,
      html: this.plantilla({
        titulo,
        preheader:
          'Guarda este link para retomar tu diagnóstico donde lo dejaste.',
        parrafos: [
          `Hola <strong>${this.esc(empresaNombre)}</strong>, empezaste tu Diagnóstico de Madurez en RR.HH.`,
          'Puedes retomarlo donde lo dejaste con el botón de abajo. <strong>Guarda este correo</strong>: es tu única forma de volver a tu diagnóstico.',
        ],
        cta: { texto: 'Continuar mi diagnóstico', url: link },
      }),
    });
  }

  // Retención (Ley 21.719, docs/retencion-datos.md): aviso previo al borrado
  // automático de un lead sin actividad hace 24 meses. RetencionService llama
  // esto 4 veces por empresa (30, 14, 7 y 1 día antes), nunca más de una vez
  // por hito.
  async avisoBorradoProximo(
    correoCliente: string,
    empresaNombre: string,
    diasRestantes: 30 | 14 | 7 | 1,
    fechaBorrado: Date,
  ): Promise<void> {
    const fecha = fechaBorrado.toLocaleDateString('es-CL', {
      dateStyle: 'long',
    });
    const plural = diasRestantes === 1 ? 'día' : 'días';
    const titulo =
      diasRestantes === 1
        ? 'Tus datos se eliminan mañana'
        : `Tus datos se eliminan en ${diasRestantes} días`;
    await this.enviar({
      to: correoCliente,
      subject:
        diasRestantes === 1
          ? 'Última oportunidad: tus datos se eliminan mañana · PPT HR'
          : `Tus datos se eliminan en ${diasRestantes} días · PPT HR`,
      text: `Hola ${empresaNombre}, no hemos tenido actividad con tu empresa en los últimos 24 meses. Por nuestra política de retención de datos, tu diagnóstico y tus datos de contacto se eliminarán el ${fecha} (en ${diasRestantes} ${plural}). Si quieres conservarlos o retomar el diagnóstico, escríbenos a contacto@ppthr.cl.`,
      html: this.plantilla({
        titulo,
        preheader: `Sin actividad hace 24 meses: tus datos se eliminan el ${fecha}.`,
        parrafos: [
          `Hola <strong>${this.esc(empresaNombre)}</strong>, no hemos tenido actividad con tu empresa en los últimos 24 meses.`,
          `Por nuestra <strong>política de retención de datos</strong> (Ley 21.719), tu diagnóstico y tus datos de contacto se eliminarán el <strong>${this.esc(fecha)}</strong> (en ${this.esc(diasRestantes)} ${plural}).`,
          'Si quieres conservarlos o retomar tu diagnóstico, solo tienes que escribirnos antes de esa fecha.',
        ],
        cta: {
          texto: 'Escribir a contacto@ppthr.cl',
          url: 'mailto:contacto@ppthr.cl',
        },
      }),
    });
  }

  // Se manda cuando el admin activa un informe (Ejecutivo/Hoja de Ruta/Carta
  // Gantt) — hasta ahora activar() quedaba mudo: el cliente recién se
  // enteraba si entraba a la Suite. Adjunta el archivo real, ya renderizado.
  async avisoInformeActivado(
    correoCliente: string,
    empresaNombre: string,
    tipo: 'EJECUTIVO' | 'HOJA_RUTA' | 'GANTT',
    archivo: { filename: string; content: Buffer; contentType: string },
    urlSuite?: string,
  ): Promise<void> {
    const NOMBRE_TIPO: Record<'EJECUTIVO' | 'HOJA_RUTA' | 'GANTT', string> = {
      EJECUTIVO: 'Informe Ejecutivo',
      HOJA_RUTA: 'Hoja de Ruta',
      GANTT: 'Carta Gantt',
    };
    const nombreTipo = NOMBRE_TIPO[tipo];
    const titulo = `Tu ${nombreTipo} ya está disponible`;
    await this.enviar({
      to: correoCliente,
      subject: `Tu ${nombreTipo} de PPT HR está listo`,
      text: `Hola ${empresaNombre}, tu ${nombreTipo} ya está disponible. Adjunto a este correo lo encontrarás; también puedes verlo y descargarlo en Mis Informes.`,
      html: this.plantilla({
        titulo,
        preheader: `Tu ${nombreTipo} ya está disponible para descargar.`,
        parrafos: [
          `Hola <strong>${this.esc(empresaNombre)}</strong>, tu <strong>${this.esc(nombreTipo)}</strong> ya está disponible.`,
          'Lo encontrarás adjunto a este correo. También puedes verlo y descargarlo cuando quieras desde Mis Informes, en tu Suite.',
        ],
        cta: urlSuite
          ? { texto: 'Ir a Mis Informes', url: urlSuite }
          : undefined,
      }),
      attachments: [archivo],
    });
  }
}
