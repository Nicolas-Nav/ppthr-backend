/**
 * Saca la escala de 1 a 5 de la encuesta: las últimas 4 preguntas que la usaban
 * pasan a Sí / Parcial / No (pedido de Patricio, ago-2026 — "mejor sacar la
 * escala de 1 a 5 donde aparezcan").
 *
 * El seed ya queda con `"resp": "spn"`, así que esto es solo para las bases que
 * ya existen (dev y producción). Correr una vez por base.
 *
 * Las 4 son condicionales y sus gates usan el valor "5", que en Sí/Parcial/No
 * es "Sí" (5/3/0), así que siguen abriéndose igual y no hay que tocarlos.
 *
 * Ojo con el puntaje: en la escala clásica el peor valor ("1") vale 20%; en
 * Sí/Parcial/No un "No" vale 0%. Estas 4 preguntas quedan más exigentes.
 *
 *   npx ts-node -r tsconfig-paths/register src/scripts/preguntas-si-parcial-no.ts
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const pendientes = await prisma.pregunta.findMany({
    where: { estiloEscala: 'UNO_A_CINCO' },
    select: { id: true, texto: true },
    orderBy: { id: 'asc' },
  });

  if (pendientes.length === 0) {
    console.log('No queda ninguna pregunta con escala 1-5.');
    return;
  }

  for (const p of pendientes) {
    console.log(`#${p.id} -> SI_PARCIAL_NO · ${p.texto}`);
  }

  const { count } = await prisma.pregunta.updateMany({
    where: { estiloEscala: 'UNO_A_CINCO' },
    data: { estiloEscala: 'SI_PARCIAL_NO' },
  });
  console.log(`\nactualizadas: ${count}`);

  // Las respuestas viejas quedaron con valores que Sí/Parcial/No no usa (1, 2 y
  // 4). Se dejan como están: son diagnósticos ya cerrados y su puntaje histórico
  // no debería moverse. Solo se avisa por si alguno sigue en curso.
  const sueltas = await prisma.respuestaDiagnostico.count({
    where: {
      preguntaId: { in: pendientes.map((p) => p.id) },
      valorEscala: { notIn: [0, 3, 5] },
    },
  });
  if (sueltas > 0) {
    console.log(
      `aviso: ${sueltas} respuestas viejas tienen un valor de la escala 1-5 ` +
        `(no es 0/3/5). Si el diagnóstico sigue abierto, esa pregunta va a ` +
        `aparecer sin opción marcada y hay que responderla de nuevo.`,
    );
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => void prisma.$disconnect());
