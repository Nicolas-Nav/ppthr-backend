/**
 * Deja la tabla empresas lista para `rut @unique`.
 *
 * Hasta ago-2026 el RUT no se validaba ni se normalizaba en el backend, así que
 * quedaron tres problemas mezclados: RUTs inválidos, el mismo RUT escrito de
 * formas distintas ("153599912" vs "15.359.991-2") y empresas duplicadas (en dev
 * había un RUT repetido 8 veces).
 *
 * Qué hace, en orden:
 *   1. Normaliza a "15.359.991-2" todos los RUTs válidos.
 *   2. Agrupa por RUT y fusiona los duplicados: elige una empresa que se queda,
 *      le mueve diagnósticos y solicitudes de las demás, y borra las demás.
 *   3. Reporta los RUTs inválidos que quedan (no los inventa: si el dígito
 *      verificador está malo hay que corregirlo a mano o borrar el registro).
 *
 * Se queda la empresa con ClienteSuite; si ninguna lo tiene, la más antigua
 * (es la que suele tener la historia). Correr con --aplicar para escribir;
 * sin la bandera solo muestra lo que haría.
 *
 *   npx ts-node -r tsconfig-paths/register src/scripts/normalizar-ruts-empresas.ts
 *   npx ts-node -r tsconfig-paths/register src/scripts/normalizar-ruts-empresas.ts --aplicar
 */
import { PrismaClient } from '@prisma/client';
import { normalizarRut, rutEsValido } from '../common/rut';

const prisma = new PrismaClient();
const aplicar = process.argv.includes('--aplicar');

/**
 * `--queda=4,17` fija qué empresa sobrevive en su grupo, en vez de dejarlo a la
 * heurística. Hace falta cuando el "duplicado" no es la misma empresa cargada
 * dos veces sino varias pruebas con el mismo RUT: ahí la más antigua no es
 * necesariamente la ficha que se quiere conservar.
 */
const fijados = new Set(
  (process.argv.find((a) => a.startsWith('--queda='))?.split('=')[1] ?? '')
    .split(',')
    .filter(Boolean)
    .map(Number),
);

async function main() {
  const empresas = await prisma.empresa.findMany({
    orderBy: { id: 'asc' },
    select: {
      id: true,
      rut: true,
      razonSocial: true,
      createdAt: true,
      clienteSuite: { select: { id: true } },
      _count: { select: { diagnosticos: true, solicitudes: true } },
    },
  });
  console.log(`empresas: ${empresas.length}\n`);

  // 1 · Normalizar los válidos.
  const porNormalizar = empresas
    .map((e) => ({ ...e, normalizado: normalizarRut(e.rut) }))
    .filter((e) => rutEsValido(e.rut) && e.normalizado !== e.rut);
  console.log(`-- RUTs a normalizar: ${porNormalizar.length}`);
  for (const e of porNormalizar) {
    console.log(`   #${e.id} ${e.rut} -> ${e.normalizado}`);
  }

  // 2 · Duplicados (sobre el RUT ya normalizado).
  const grupos = new Map<string, typeof empresas>();
  for (const e of empresas) {
    const clave = rutEsValido(e.rut) ? normalizarRut(e.rut) : e.rut.trim();
    grupos.set(clave, [...(grupos.get(clave) ?? []), e]);
  }
  const duplicados = [...grupos.entries()].filter(([, g]) => g.length > 1);
  console.log(`\n-- RUTs duplicados: ${duplicados.length} grupos`);
  const plan: { rut: string; quedaId: number; borrarIds: number[] }[] = [];
  for (const [rut, grupo] of duplicados) {
    const queda =
      grupo.find((e) => fijados.has(e.id)) ??
      grupo.find((e) => e.clienteSuite) ??
      [...grupo].sort(
        (a, b) =>
          b._count.diagnosticos - a._count.diagnosticos ||
          a.createdAt.getTime() - b.createdAt.getTime(),
      )[0];
    const borrarIds = grupo.filter((e) => e.id !== queda.id).map((e) => e.id);
    plan.push({ rut, quedaId: queda.id, borrarIds });
    console.log(
      `   ${rut} x${grupo.length} -> queda #${queda.id} "${queda.razonSocial}"` +
        `${queda.clienteSuite ? ' (ClienteSuite)' : ''}, se borran ${borrarIds.join(', ')}`,
    );
  }

  // 3 · Inválidos que quedan (después de fusionar).
  const invalidos = empresas.filter((e) => !rutEsValido(e.rut));
  console.log(`\n-- RUTs inválidos: ${invalidos.length}`);
  for (const e of invalidos) {
    console.log(`   #${e.id} "${e.rut}" — ${e.razonSocial}`);
  }

  if (!aplicar) {
    console.log('\n(simulación: nada se escribió. Usa --aplicar)');
    return;
  }

  // Se fusiona primero y se normaliza después: si se normaliza antes, dos
  // filas del mismo grupo pueden chocar entre ellas a mitad de camino.
  for (const { quedaId, borrarIds } of plan) {
    await prisma.$transaction([
      prisma.diagnostico.updateMany({
        where: { empresaId: { in: borrarIds } },
        data: { empresaId: quedaId },
      }),
      prisma.solicitud.updateMany({
        where: { empresaId: { in: borrarIds } },
        data: { empresaId: quedaId },
      }),
      prisma.empresa.deleteMany({ where: { id: { in: borrarIds } } }),
    ]);
  }
  console.log(`\nfusionados: ${plan.length} grupos`);

  let normalizados = 0;
  for (const e of porNormalizar) {
    const sigueViva = await prisma.empresa.findUnique({ where: { id: e.id } });
    if (!sigueViva) continue;
    await prisma.empresa.update({
      where: { id: e.id },
      data: { rut: e.normalizado },
    });
    normalizados++;
  }
  console.log(`normalizados: ${normalizados}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => void prisma.$disconnect());
