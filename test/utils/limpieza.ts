import { PrismaService } from '../../src/prisma/prisma.service';

/**
 * Borra una empresa de prueba con todo lo que cuelga de ella.
 *
 * Reintenta porque hay una carrera real: `finalizar` dispara la generación del
 * Informe Ejecutivo en segundo plano (a propósito, para no bloquear la
 * respuesta), así que un `informes_generados` puede insertarse justo después
 * de que la limpieza borró los informes y antes de borrar el diagnóstico —
 * y el FK `informes_generados_diagnosticoId_fkey` tumba el afterAll, dejando
 * la suite en rojo aunque todos los tests hayan pasado.
 *
 * Los deletes van por relación (`diagnostico: { empresaId }`) y no por una
 * lista de ids capturada antes, para que también alcancen a lo que se haya
 * creado mientras tanto.
 */
/**
 * Borra la empresa de prueba que haya quedado con ese RUT de una corrida
 * anterior, antes de crearla de nuevo.
 *
 * Hace falta desde que el RUT es único: si un `afterAll` no alcanzó a correr
 * (una corrida cortada a la mitad), el `POST /empresas` del `beforeAll` ya no
 * crea nada — enlaza con la ficha vieja. Y si esa ficha además quedó convertida
 * en ClienteSuite, la ruta pública responde 409 y la suite entera se cae con
 * errores que no tienen nada que ver con lo que se está probando.
 */
export async function borrarEmpresaPorRut(
  prisma: PrismaService,
  rut: string,
): Promise<void> {
  const previa = await prisma.empresa.findUnique({ where: { rut } });
  if (!previa) return;
  await prisma.usuario.deleteMany({
    where: { clienteSuite: { empresaId: previa.id } },
  });
  await prisma.marcoEstrategico.deleteMany({
    where: { clienteSuite: { empresaId: previa.id } },
  });
  await prisma.clienteSuite.deleteMany({ where: { empresaId: previa.id } });
  await limpiarEmpresa(prisma, previa.id);
}

export async function limpiarEmpresa(
  prisma: PrismaService,
  empresaId: number | undefined,
  intentos = 3,
): Promise<void> {
  if (!empresaId) return;

  for (let i = 1; i <= intentos; i++) {
    try {
      await prisma.informeGenerado.deleteMany({
        where: { diagnostico: { empresaId } },
      });
      await prisma.respuestaDiagnostico.deleteMany({
        where: { diagnostico: { empresaId } },
      });
      await prisma.dimensionResultado.deleteMany({
        where: { diagnostico: { empresaId } },
      });
      await prisma.solicitud.deleteMany({ where: { empresaId } });
      await prisma.diagnostico.deleteMany({ where: { empresaId } });
      await prisma.empresa.deleteMany({ where: { id: empresaId } });
      return;
    } catch (error) {
      if (i === intentos) throw error;
      // Deja que termine de escribir el trabajo en segundo plano y reintenta.
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}
