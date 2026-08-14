import { PrismaClient, TipoRespuesta, TipoFactual } from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';

const prisma = new PrismaClient();

interface ItemRaw {
  num: number;
  subarea: string;
  pregunta: string;
  multa_utm?: string;
  art?: string;
  gravedad?: string;
  factual?: true | 'select' | 'number';
  hrkey?: string;
  options?: string[];
  nota?: string;
  gate?: { q: number; show?: string[]; hide?: string[] };
  resp?: 'spn' | 'lik';
  /** Cumplimiento Legal: tercera opción "No aplica" en vez de "Parcial". */
  no_aplica?: true;
}

interface ModuloRaw {
  info: { title: string; fase: 'SUITE' | 'FDT' };
  items: ItemRaw[];
}

// Son rangos dentro de una clase de caracteres, sin cuantificadores anidados;
// y el seed corre offline sobre un JSON del repo, no sobre entrada de nadie.
const EMOJI_RANGES =
  // eslint-disable-next-line security/detect-unsafe-regex
  /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/gu;
const VARIATION_SELECTOR = /\u{FE0F}/gu;

function limpiarEmojis(texto: string): string {
  return texto
    .replace(EMOJI_RANGES, '')
    .replace(VARIATION_SELECTOR, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function parseMultaUtm(multaUtm?: string): {
  min: number | null;
  max: number | null;
} {
  if (!multaUtm) return { min: null, max: null };
  const rango = multaUtm.match(/(\d+)\s*-\s*(\d+)/);
  if (rango) return { min: Number(rango[1]), max: Number(rango[2]) };
  // Valor único (ej. "150"): min = max. Las "variable"/otros quedan null.
  const unico = multaUtm.match(/^\s*(\d+)\s*$/);
  if (unico) return { min: Number(unico[1]), max: Number(unico[1]) };
  return { min: null, max: null };
}

function tipoFactualDe(factual: ItemRaw['factual']): TipoFactual | null {
  if (factual === 'select') return 'SELECCION';
  if (factual === 'number') return 'NUMERICO';
  if (factual === true) return 'BOOLEANO';
  return null;
}

async function main() {
  const rawPath = path.join(__dirname, 'seed-data', 'preguntas.json');
  const data = JSON.parse(fs.readFileSync(rawPath, 'utf-8')) as Record<
    string,
    ModuloRaw
  >;

  await prisma.pregunta.deleteMany();

  // orden (dimension, ordenOriginal 0-based) -> id real en BD, para resolver
  // "gate.q" (índice de la pregunta de control dentro del mismo módulo).
  const idPorDimensionYOrden = new Map<string, number>();
  // pendientes de gate: se resuelven en una segunda pasada, una vez que
  // todas las preguntas del módulo ya tienen id.
  const gatesPendientes: {
    preguntaId: number;
    dimension: string;
    ordenControl: number;
    gateTipo: 'MOSTRAR_SI' | 'OCULTAR_SI';
    gateValores: string[];
  }[] = [];

  for (const modulo of Object.values(data)) {
    const dimension = limpiarEmojis(modulo.info.title);
    const tipoRespuestaModulo: TipoRespuesta =
      modulo.info.fase === 'FDT' ? 'CUMPLIMIENTO' : 'ESCALA_1_5';

    for (const [index, item] of modulo.items.entries()) {
      const { min, max } = parseMultaUtm(item.multa_utm);
      const tipoFactual = tipoFactualDe(item.factual);
      const tipoRespuesta = tipoFactual ? 'FACTUAL' : tipoRespuestaModulo;
      // Sí/Parcial/No (spn) es una variante visual de ESCALA_1_5: se guarda
      // en la misma columna valorEscala, restringida a 0/3/5 (ver
      // EncuestasService.guardarRespuesta()). "lik" o sin resp = escala clásica.
      const estiloEscala =
        tipoRespuesta === 'ESCALA_1_5'
          ? item.resp === 'spn'
            ? 'SI_PARCIAL_NO'
            : 'UNO_A_CINCO'
          : null;

      const pregunta = await prisma.pregunta.create({
        data: {
          dimension,
          subarea: limpiarEmojis(item.subarea),
          texto: limpiarEmojis(item.pregunta),
          tipoRespuesta,
          estiloEscala,
          orden: index + 1,
          articuloLegal: item.art ?? null,
          gravedad: item.gravedad ?? null,
          multaUtmMin: min,
          multaUtmMax: max,
          tipoFactual,
          opciones: item.options?.map(limpiarEmojis) ?? [],
          hrkey: item.hrkey ?? null,
          nota: item.nota ? limpiarEmojis(item.nota) : null,
          permiteNoAplica: item.no_aplica === true,
        },
      });

      idPorDimensionYOrden.set(`${dimension}::${index}`, pregunta.id);

      if (item.gate) {
        gatesPendientes.push({
          preguntaId: pregunta.id,
          dimension,
          ordenControl: item.gate.q,
          gateTipo: item.gate.show ? 'MOSTRAR_SI' : 'OCULTAR_SI',
          gateValores: item.gate.show ?? item.gate.hide ?? [],
        });
      }
    }

    console.log(`${modulo.info.title}: ${modulo.items.length} preguntas`);
  }

  for (const gate of gatesPendientes) {
    const preguntaCondicionId = idPorDimensionYOrden.get(
      `${gate.dimension}::${gate.ordenControl}`,
    );
    if (!preguntaCondicionId) {
      console.warn(
        `No se encontró la pregunta de control para el gate de la pregunta ${gate.preguntaId} (dimension=${gate.dimension}, q=${gate.ordenControl})`,
      );
      continue;
    }
    await prisma.pregunta.update({
      where: { id: gate.preguntaId },
      data: {
        preguntaCondicionId,
        gateTipo: gate.gateTipo,
        gateValores: gate.gateValores,
      },
    });
  }

  const total = await prisma.pregunta.count();
  const conGate = await prisma.pregunta.count({
    where: { preguntaCondicionId: { not: null } },
  });
  const factuales = await prisma.pregunta.count({
    where: { tipoRespuesta: 'FACTUAL' },
  });
  console.log(
    `\nTotal cargado: ${total} preguntas (${conGate} con gate, ${factuales} factuales)`,
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
