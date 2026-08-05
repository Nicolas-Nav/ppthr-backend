// Script puntual (correr una sola vez): Patricio confirmó que la pregunta 56
// (procedimiento de reclamo por igualdad de remuneraciones) va también en el
// gate de la pregunta 19 (RIOHS) — quedaba pendiente en el README/ROADMAP.
//
// Uso: npx ts-node src/scripts/actualizar-gate-pregunta-56.ts
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const dimension = 'Cumplimiento Legal y Fiscalización';

  const riohs = await prisma.pregunta.findFirstOrThrow({
    where: {
      dimension,
      texto: {
        contains: 'Existe Reglamento Interno de Orden, Higiene y Seguridad',
      },
    },
  });
  const pregunta56 = await prisma.pregunta.findFirstOrThrow({
    where: {
      dimension,
      texto:
        '¿El Reglamento Interno contiene el procedimiento de reclamo por igualdad de remuneraciones entre hombres y mujeres? (Ley 20.348, Art. 62 bis CT)',
    },
  });

  await prisma.pregunta.update({
    where: { id: pregunta56.id },
    data: {
      preguntaCondicionId: riohs.id,
      gateTipo: 'OCULTAR_SI',
      gateValores: ['no_cumple'],
    },
  });

  console.log(
    `[GATE] #${pregunta56.id} depende de #${riohs.id} (oculta si RIOHS = No cumple)`,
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
