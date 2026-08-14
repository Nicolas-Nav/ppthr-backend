import { z } from 'zod';

/**
 * Forma esperada de lo que devuelve Claude para cada informe (H-15).
 *
 * Hasta ahora solo se hacía `JSON.parse`: si el modelo devolvía JSON válido
 * pero con otra estructura —un campo que cambió de nombre, una lista donde se
 * esperaba un texto—, el error aparecía mucho más tarde, al renderizar, y el
 * cliente se encontraba con una descarga rota. Peor: el contenido malo ya
 * estaba guardado en la base.
 *
 * Validar acá cumple dos funciones a la vez:
 *
 * 1. **Seguridad.** Es el control final frente a una inyección de prompt. La
 *    defensa principal ya está en `claude.service.ts` (delimitadores explícitos
 *    y `@MaxLength` en los campos del formulario público), pero delimitar es
 *    mitigación, no garantía. La salida termina en un PDF con membrete de PPT HR
 *    que se manda por correo, así que conviene que solo puedan llegar los campos
 *    que el renderizador consume, con topes de largo.
 * 2. **Robustez.** Elimina la clase entera de fallos "el modelo devolvió otra
 *    forma y el render explotó en producción".
 *
 * Los campos no declarados se **descartan** (comportamiento por defecto de zod):
 * lo que se guarda es exactamente lo que se pinta, ni más ni menos.
 *
 * Los topes son holgados a propósito. No están para cuestionar la redacción del
 * modelo sino para que un texto desbocado no llegue al PDF; ajustarlos hacia
 * abajo obligaría a regenerar informes válidos, que cuesta una llamada a Claude
 * de más de un minuto.
 */

const LINEA = 300;
const PARRAFO = 4000;

const texto = (max: number) => z.string().max(max);

export const EsquemaEjecutivo = z.object({
  laEmpresa: texto(PARRAFO),
  mercado: texto(PARRAFO),
  queSignifica: texto(PARRAFO),
  planAccion: z
    .array(
      z.object({
        titulo: texto(LINEA),
        prioridad: z.enum(['CRITICO', 'IMPORTANTE', 'MEJORA']),
        plazo: texto(LINEA),
        problema: texto(PARRAFO),
        porQueImporta: texto(PARRAFO),
        solucion: texto(PARRAFO),
        comoHacerlo: texto(PARRAFO),
      }),
    )
    .max(30),
  fortalezas: z.array(texto(LINEA)).max(30),
  resumenFortalezas: texto(PARRAFO),
  conclusion: texto(PARRAFO),
  pasosASeguir: z
    .array(z.object({ cuando: texto(LINEA), accion: texto(PARRAFO) }))
    .max(30),
});

const AccionSmart = z.object({
  grupo: z.enum(['CUMPLIMIENTO_LEGAL', 'FUNDAMENTOS', 'MEDICION']),
  accion: texto(LINEA),
  especifico: texto(PARRAFO),
  indicador: texto(PARRAFO),
  alcanzable: texto(PARRAFO),
  relevante: texto(PARRAFO),
  plazo: texto(LINEA),
  responsable: texto(LINEA),
});

export const EsquemaHojaRuta = z.object({
  portada: z.object({
    empresa: texto(LINEA),
    nivelMadurezGlobal: texto(LINEA),
    fecha: texto(LINEA),
  }),
  accionesPrioritarias: z.array(AccionSmart).max(40),
  accionesRecomendables: z
    .array(
      z.object({
        accion: texto(LINEA),
        especifico: texto(PARRAFO),
        indicador: texto(PARRAFO),
        alcanzable: texto(PARRAFO),
        relevante: texto(PARRAFO),
        cuando: texto(LINEA),
      }),
    )
    .max(40),
  accionesCondicionales: z
    .array(z.object({ accion: texto(LINEA), aplicaSi: texto(PARRAFO) }))
    .max(40),
  cierre: texto(PARRAFO),
});

export const EsquemaGantt = z.object({
  tareas: z
    .array(
      z.object({
        fase: z.enum(['CUMPLIMIENTO', 'FUNDAMENTOS', 'RECOMENDABLES']),
        tarea: texto(LINEA),
        pasos: z.array(texto(PARRAFO)).max(30),
        dimension: texto(LINEA),
        prioridad: texto(LINEA),
        responsable: texto(LINEA),
        // El renderizador los usa para posicionar la barra del cronograma: si
        // llegan fuera de rango, la Carta Gantt sale ilegible.
        inicioMes: z.number().int().min(0).max(36),
        duracionSemanas: z.number().int().min(1).max(200),
      }),
    )
    .max(100),
});

export const ESQUEMA_POR_TIPO = {
  EJECUTIVO: EsquemaEjecutivo,
  HOJA_RUTA: EsquemaHojaRuta,
  GANTT: EsquemaGantt,
} as const;
