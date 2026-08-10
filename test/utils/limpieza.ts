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
