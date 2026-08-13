/**
 * Pasa a ACTIVADO los informes que quedaron en GENERADO.
 *
 * Desde ago-2026 generar un informe es la entrega completa: nace ACTIVADO y
 * sale por correo en el mismo paso, y el botón "Activar" del panel dejó de
 * existir. Los informes creados antes del cambio quedaron en GENERADO sin
 * ninguna forma de entregarlos desde la interfaz.
 *
 * NO manda correos: solo corrige el estado. Si hay que reenviar alguno, se
 * regenera desde el panel.
 *
 *   npx ts-node -r tsconfig-paths/register src/scripts/activar-informes-generados.ts
 *   npx ts-node -r tsconfig-paths/register src/scripts/activar-informes-generados.ts --aplicar
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const aplicar = process.argv.includes('--aplicar');

async function main() {
  const pendientes = await prisma.informeGenerado.findMany({
    where: { estado: 'GENERADO' },
    select: {
      id: true,
      tipo: true,
      fechaGeneracion: true,
      diagnostico: { select: { empresa: { select: { razonSocial: true } } } },
    },
    orderBy: { id: 'asc' },
  });

  console.log(`informes en GENERADO: ${pendientes.length}`);
  for (const i of pendientes) {
    console.log(
      `  #${i.id} ${i.tipo.padEnd(10)} ${i.fechaGeneracion.toISOString().slice(0, 10)}  ${i.diagnostico.empresa.razonSocial}`,
    );
  }

  if (pendientes.length === 0) return;
  if (!aplicar) {
    console.log('\n(simulación: nada se escribió. Usa --aplicar)');
    return;
  }

  const { count } = await prisma.informeGenerado.updateMany({
    where: { estado: 'GENERADO' },
    data: { estado: 'ACTIVADO' },
  });
  console.log(`\nactivados: ${count}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => void prisma.$disconnect());
