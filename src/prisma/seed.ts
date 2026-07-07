import { PrismaClient, TipoRespuesta } from '@prisma/client';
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
}

interface ModuloRaw {
  info: { title: string; fase: 'SUITE' | 'FDT' };
  items: ItemRaw[];
}

const EMOJI_RANGES =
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
  const match = multaUtm.match(/(\d+)\s*-\s*(\d+)/);
  if (!match) return { min: null, max: null };
  return { min: Number(match[1]), max: Number(match[2]) };
}

async function main() {
  const rawPath = path.join(__dirname, 'seed-data', 'preguntas.json');
  const data = JSON.parse(fs.readFileSync(rawPath, 'utf-8')) as Record<
    string,
    ModuloRaw
  >;

  await prisma.pregunta.deleteMany();

  for (const modulo of Object.values(data)) {
    const tipoRespuesta: TipoRespuesta =
      modulo.info.fase === 'FDT' ? 'CUMPLIMIENTO' : 'ESCALA_1_5';

    const preguntas = modulo.items.map((item, index) => {
      const { min, max } = parseMultaUtm(item.multa_utm);
      return {
        dimension: limpiarEmojis(modulo.info.title),
        subarea: limpiarEmojis(item.subarea),
        texto: limpiarEmojis(item.pregunta),
        tipoRespuesta,
        orden: index + 1,
        articuloLegal: item.art ?? null,
        gravedad: item.gravedad ?? null,
        multaUtmMin: min,
        multaUtmMax: max,
      };
    });

    await prisma.pregunta.createMany({ data: preguntas });
    console.log(`${modulo.info.title}: ${preguntas.length} preguntas`);
  }

  const total = await prisma.pregunta.count();
  console.log(`\nTotal cargado: ${total} preguntas`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
