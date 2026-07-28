import { Injectable } from '@nestjs/common';
import {
  OPCIONES_INICIALES,
  TipoCatalogo,
  normalizarValor,
} from './catalogos.datos';

@Injectable()
export class CatalogosService {
  // Resuelve el valor a guardar en la Empresa para sector/área/industria. Si
  // coincide (ignorando mayúsculas/minúsculas) con una opción fija conocida,
  // devuelve la canónica; si es un valor nuevo escrito en "Otro", lo normaliza
  // (primera letra mayúscula, resto minúscula). NO se guarda en ningún catálogo
  // compartido: el valor queda solo en la Empresa (lo ven el admin en su panel
  // y la propia empresa), nunca aparece como opción a otras. Vacío → ''.
  resolver(tipo: TipoCatalogo, valorCrudo: string | undefined | null): string {
    const norm = normalizarValor(valorCrudo ?? '');
    if (!norm) return '';
    const canon = OPCIONES_INICIALES[tipo].find(
      (o) => o.toLowerCase() === norm.toLowerCase(),
    );
    return canon ?? norm;
  }
}
