// Script puntual (correr una vez por base) para los cambios de Patricio del
// 2026-08-10 sobre las preguntas YA existentes, SIN re-seedear (el seed borra
// y recrea todo, y hay diagnósticos que referencian preguntas por id).
//
// Uso:  npx ts-node src/scripts/actualizar-preguntas-2026-08-10.ts
// Contra Cloud SQL: levantar el proxy y pasar DATABASE_URL por el shell.
//
// 1) Marca permiteNoAplica en las 12 preguntas de Cumplimiento Legal cuya
//    tercera opción debe ser "No aplica" (no penaliza) en vez de "Parcial"
//    (que ahora suma multa igual que "No cumple").
// 2) Relaciones Laborales: "¿La empresa monitorea el clima...?" pasa de la
//    escala 1-5 a Sí/Parcial/No.
//
// NOTA sobre datos históricos: las respuestas viejas que se guardaron como NA
// cuando la etiqueta decía "Parcial" NO se convierten a PARCIAL. En producción
// da lo mismo (la base nace sin diagnósticos) y en Aiven es data de prueba;
// convertirlas a ciegas sería adivinar qué quiso decir cada usuario.
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const CON_NO_APLICA = [
  // Depende del tamaño de la empresa
  '¿Existe Comité Paritario de Higiene y Seguridad (obligatorio con +25 trabajadores)?',
  '¿Se aplica el cuestionario de riesgo psicosocial CEAL-SM/SUSESO y existe un Comité de Aplicación? (obligatorio desde 10 trabajadores)',
  // Puede que la empresa no tenga trabajadoras
  '¿Se respetan los permisos de maternidad (pre y postnatal) sin condicionarlos a permanencia o renovación?',
  '¿Se cumple con el beneficio de sala cuna cuando corresponde (empresas con +20 trabajadoras)?',
  // Ley de Inclusión Laboral: solo rige desde 100 trabajadores
  '¿Se cumple la Ley de Inclusión Laboral (1% de trabajadores con discapacidad en empresas con +100 trab.)? (Ley 21.015)',
  '¿Realiza la comunicación electrónica anual de la Ley de Inclusión en Mi DT (antes del 31 de enero) y cuenta con gestor de inclusión certificado? (empresas 100+)',
  // Puede que la empresa no tenga teletrabajo
  '¿Existe un pacto de trabajo a distancia o teletrabajo por escrito para quienes lo realizan? (Art. 152 quáter G CT)',
  '¿El pacto de teletrabajo fue registrado en la Dirección del Trabajo dentro de los 15 días siguientes? (Art. 152 quáter O CT)',
  // Puede que la empresa no subcontrate servicios ni trabajadores
  '¿La empresa exige a sus contratistas los certificados de cumplimiento laboral y previsional (F30 y F30-1)?',
  '¿Ejerce el derecho a información y retención para limitar su responsabilidad a subsidiaria y no solidaria?',
  '¿Vela por la seguridad y salud de los trabajadores subcontratados que operan en sus dependencias? (Art. 66 bis Ley 16.744)',
  // Puede que no haya remuneración variable ni diaria
  '¿Se paga correctamente la semana corrida a los trabajadores con remuneración variable o diaria? (Art. 45 CT)',
];

async function marcarNoAplica() {
  for (const texto of CON_NO_APLICA) {
    const pregunta = await prisma.pregunta.findFirstOrThrow({
      where: { dimension: 'Cumplimiento Legal y Fiscalización', texto },
    });
    await prisma.pregunta.update({
      where: { id: pregunta.id },
      data: { permiteNoAplica: true },
    });
    console.log(`[NO APLICA] #${pregunta.id} "${texto.slice(0, 62)}..."`);
  }
}

async function climaRelacionesASiParcialNo() {
  const texto = '¿La empresa monitorea el clima de relaciones laborales?';
  const pregunta = await prisma.pregunta.findFirstOrThrow({
    where: { dimension: 'Relaciones Laborales', texto },
  });
  await prisma.pregunta.update({
    where: { id: pregunta.id },
    data: { estiloEscala: 'SI_PARCIAL_NO' },
  });
  console.log(`[SI/PARCIAL/NO] #${pregunta.id} "${texto}"`);
}

async function main() {
  await marcarNoAplica();
  await climaRelacionesASiParcialNo();

  const total = await prisma.pregunta.count({
    where: { permiteNoAplica: true },
  });
  console.log(`\nListo. Preguntas con "No aplica": ${total} (esperado 12).`);
  console.log('Reiniciar el backend para refrescar el caché de preguntas.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
