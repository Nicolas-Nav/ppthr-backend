import { IsEnum } from 'class-validator';
import { EstadoSolicitud } from '@prisma/client';

export class ActualizarEstadoSolicitudDto {
  @IsEnum(EstadoSolicitud)
  estado!: EstadoSolicitud;
}
