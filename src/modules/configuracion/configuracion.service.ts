import { Injectable, Logger } from '@nestjs/common';

// Última UTM conocida al escribir esto (ago-2026). Solo se usa si
// mindicador.cl no responde Y todavía no hay ningún valor en caché — es el
// último recurso para no romper el cálculo de exposición a multas.
const UTM_CLP_REFERENCIA = 71649;

// La UTM la fija el SII una vez al mes: 12h de caché evita golpear la API
// externa en cada carga de encuesta/resultados sin volverse desactualizado.
const CACHE_TTL_MS = 12 * 60 * 60 * 1000;
// Si terminamos usando el valor de referencia (falló el fetch), reintentamos
// mucho antes que las 12h normales — un timeout de cold start en Cloud Run es
// transitorio, no tiene sentido quedarse en "referencia" medio día por eso.
const CACHE_TTL_REFERENCIA_MS = 5 * 60 * 1000;

export interface EstadoUtm {
  utmClp: number;
  fuente: 'mindicador.cl' | 'referencia';
  actualizadoEn: Date;
}

@Injectable()
export class ConfiguracionService {
  private readonly logger = new Logger(ConfiguracionService.name);
  private cache: EstadoUtm | null = null;

  async obtenerUtm(forzar = false): Promise<EstadoUtm> {
    const ttl =
      this.cache?.fuente === 'referencia'
        ? CACHE_TTL_REFERENCIA_MS
        : CACHE_TTL_MS;
    const vencida =
      !this.cache || Date.now() - this.cache.actualizadoEn.getTime() > ttl;
    if (!forzar && !vencida) return this.cache!;

    try {
      // No tan corto: un cold start de Cloud Run (contenedor recién
      // arrancado) puede tardar unos segundos extra en salir a internet la
      // primera vez, y con 3s alcanzaba a ganarle. Igual queda acotado para
      // no colgar los flujos que llaman esto (ej. activar() de un informe).
      const res = await fetch('https://mindicador.cl/api/utm', {
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { serie?: { valor: number }[] };
      const valor = data.serie?.[0]?.valor;
      if (typeof valor !== 'number' || valor <= 0) {
        throw new Error('respuesta sin valor válido');
      }
      this.cache = {
        utmClp: Math.round(valor),
        fuente: 'mindicador.cl',
        actualizadoEn: new Date(),
      };
    } catch (err) {
      this.logger.warn(
        `No se pudo obtener la UTM desde mindicador.cl: ${(err as Error).message}`,
      );
      // Sin caché previa: usamos el valor de referencia para no dejar los
      // cálculos en cero. Si ya había caché, la dejamos tal cual (un valor
      // desactualizado por unas horas es mejor que ninguno).
      if (!this.cache) {
        this.cache = {
          utmClp: UTM_CLP_REFERENCIA,
          fuente: 'referencia',
          actualizadoEn: new Date(),
        };
      }
    }
    return this.cache;
  }

  async obtenerUtmClp(): Promise<number> {
    const { utmClp } = await this.obtenerUtm();
    return utmClp;
  }
}
