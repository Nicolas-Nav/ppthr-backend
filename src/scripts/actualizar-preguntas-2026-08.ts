// Script puntual (correr una sola vez) para aplicar los 13 cambios de
// Patricio (2026-08) sobre las preguntas ya existentes en la base de Aiven,
// SIN re-seedear (el seed borra y recrea todo, y en la base compartida ya
// hay diagnósticos reales/de prueba que referencian preguntas por id).
//
// Uso: npx ts-node src/scripts/actualizar-preguntas-2026-08.ts
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// Preguntas que pasan de escala 1-5 a Sí/Parcial/No (mismo storage,
// estiloEscala SI_PARCIAL_NO), identificadas por dimensión + texto actual.
const A_SI_PARCIAL_NO: { dimension: string; texto: string }[] = [
  {
    dimension: 'Estructura Organizacional',
    texto:
      '¿Los cambios de cargo o estructura se actualizan oportunamente en el sistema?',
  },
  {
    dimension: 'Desarrollo Organizacional',
    texto: '¿Las jefaturas modelan y promueven los valores de la empresa?',
  },
  {
    dimension: 'Desarrollo Organizacional',
    texto:
      '¿Existe coherencia entre lo que la empresa declara y lo que realmente hace?',
  },
  {
    dimension: 'Desarrollo Organizacional',
    texto: '¿Las personas sienten pertenencia con la organización?',
  },
  {
    dimension: 'Desarrollo Organizacional',
    texto: '¿Existe confianza entre los equipos y el liderazgo?',
  },
  {
    dimension: 'Desarrollo Organizacional',
    texto: '¿Las decisiones de las jefaturas son oportunas?',
  },
  {
    dimension: 'Desarrollo Organizacional',
    texto: '¿La comunicación entre áreas es fluida (sin problemas frecuentes)?',
  },
  {
    dimension: 'Políticas de RRHH',
    texto: '¿RRHH tiene voz y participación en los comités de gerencia?',
  },
  {
    dimension: 'Relaciones Laborales',
    texto:
      '¿La empresa mantiene una relación de diálogo y respeto con la organización sindical?',
  },
  {
    dimension: 'Relaciones Laborales',
    texto:
      '¿La empresa previene y gestiona tempranamente los conflictos laborales?',
  },
];

async function convertirASiParcialNo() {
  for (const { dimension, texto } of A_SI_PARCIAL_NO) {
    const pregunta = await prisma.pregunta.findFirstOrThrow({
      where: { dimension, texto },
    });
    await prisma.pregunta.update({
      where: { id: pregunta.id },
      data: { estiloEscala: 'SI_PARCIAL_NO' },
    });
    console.log(`[SI/PARCIAL/NO] #${pregunta.id} (${dimension}) "${texto}"`);
  }
}

async function reescribirTextoEquidadSalarial() {
  const anterior = '¿No existen brechas salariales injustificadas por género?';
  const nuevo =
    '¿La organización mantiene una política de equidad salarial libre de brechas injustificadas por género?';
  const pregunta = await prisma.pregunta.findFirstOrThrow({
    where: { dimension: 'Compensaciones y Beneficios', texto: anterior },
  });
  await prisma.pregunta.update({
    where: { id: pregunta.id },
    data: { texto: nuevo },
  });
  console.log(`[TEXTO] #${pregunta.id} "${anterior}" -> "${nuevo}"`);
}

async function gateEvaluacionDesempeno() {
  const dimension = 'Desarrollo Organizacional';
  const control = await prisma.pregunta.findFirstOrThrow({
    where: {
      dimension,
      texto: '¿Existe un modelo formal de evaluación de desempeño?',
    },
  });
  const dependiente = await prisma.pregunta.findFirstOrThrow({
    where: {
      dimension,
      texto:
        '¿Las evaluaciones se realizan con frecuencia definida (anual/semestral)?',
    },
  });
  await prisma.pregunta.update({
    where: { id: dependiente.id },
    data: {
      preguntaCondicionId: control.id,
      gateTipo: 'OCULTAR_SI',
      gateValores: ['0'],
    },
  });
  console.log(
    `[GATE] #${dependiente.id} depende de #${control.id} (oculta si No) — corrige el gate roto anterior`,
  );
}

async function gatesCumplimientoLegal() {
  const dimension = 'Cumplimiento Legal y Fiscalización';

  const riohs = await prisma.pregunta.findFirstOrThrow({
    where: {
      dimension,
      texto: {
        contains: 'Existe Reglamento Interno de Orden, Higiene y Seguridad',
      },
    },
  });
  const dependientesRiohs = [
    '¿El RIOHS fue depositado en la Inspección del Trabajo y en la SEREMI de Salud? (Art. 156 CT)',
    '¿Cada trabajador recibió una copia del RIOHS y firmó acuse de recibo?',
    '¿El RIOHS está actualizado conforme a la Ley Karin (N°21.643) y al DS 44/2024 (protocolo de acoso incorporado)?',
    '¿El RIOHS contiene el procedimiento de investigación de acoso con plazos definidos?',
  ];

  const karin = await prisma.pregunta.findFirstOrThrow({
    where: {
      dimension,
      texto:
        '¿Existe un Protocolo de Prevención de Acoso Laboral y Sexual por escrito?',
    },
  });
  const dependientesKarin = [
    '¿Existe un canal formal, confidencial y accesible para denuncias de acoso?',
    '¿Todos los trabajadores conocen el canal de denuncia y el procedimiento? (comunicación formal con registro)',
    '¿Se realizó capacitación anual en prevención de acoso laboral y sexual a TODO el personal?',
    '¿Existe registro de asistencia firmado de las capacitaciones Ley Karin?',
  ];

  const cealSm = await prisma.pregunta.findFirstOrThrow({
    where: {
      dimension,
      texto: { contains: 'cuestionario de riesgo psicosocial CEAL-SM' },
    },
  });
  const dependientesCealSm = [
    '¿Se implementaron las medidas correctivas del riesgo psicosocial y se reevalúa al menos cada 2 años?',
  ];

  for (const [control, textos] of [
    [riohs, dependientesRiohs],
    [karin, dependientesKarin],
    [cealSm, dependientesCealSm],
  ] as const) {
    for (const texto of textos) {
      const dependiente = await prisma.pregunta.findFirstOrThrow({
        where: { dimension, texto },
      });
      await prisma.pregunta.update({
        where: { id: dependiente.id },
        data: {
          preguntaCondicionId: control.id,
          gateTipo: 'OCULTAR_SI',
          gateValores: ['no_cumple'],
        },
      });
      console.log(
        `[GATE] #${dependiente.id} depende de #${control.id} (oculta si No cumple) "${texto.slice(0, 60)}..."`,
      );
    }
  }
}

async function main() {
  await convertirASiParcialNo();
  await reescribirTextoEquidadSalarial();
  await gateEvaluacionDesempeno();
  await gatesCumplimientoLegal();
  console.log(
    '\nListo. Reiniciar npm run start:dev para refrescar el caché de preguntas.',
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
