import { registerAs } from '@nestjs/config';

export default registerAs('app', () => ({
  port: parseInt(process.env.PORT ?? '3001', 10),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:3000',
  // Base del link de continuación de la encuesta (ver CorreosService.avisoLinkContinuacion).
  frontendUrl: process.env.FRONTEND_URL ?? 'http://localhost:3000',
  adminEmail: process.env.ADMIN_EMAIL ?? '',
  // Apagado por defecto a propósito: es un borrado permanente de datos de
  // empresas. Se activa recién cuando Patricio/el equipo lo revise en
  // producción (ver RetencionService).
  borradoAutomatico: process.env.RETENCION_BORRADO_AUTOMATICO === 'true',
}));
