import { IsEnum, IsNotEmpty, IsString } from 'class-validator';
import { TipoServicio } from '@prisma/client';

// Solicitud creada por el propio cliente desde la pantalla de Resultados
// (pública). El cliente NO manda monto: lo fija el sistema según el servicio,
// y la empresa se resuelve desde el token del diagnóstico (no se expone el id).
export class CrearSolicitudPublicaDto {
  @IsString()
  @IsNotEmpty()
  token!: string;

  @IsEnum(TipoServicio)
  tipoServicio!: TipoServicio;
}
