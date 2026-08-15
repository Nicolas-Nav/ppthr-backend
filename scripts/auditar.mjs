#!/usr/bin/env node
/**
 * Gate de `npm audit` para CI.
 *
 * `npm audit` no sabe de excepciones: o falla por todo o no falla por nada.
 * Este script corre la auditoría, descuenta las vulnerabilidades aceptadas a
 * sabiendas (audit-excepciones.json) y falla por cualquier otra.
 *
 * Falla también cuando una excepción CADUCA. Es a propósito: una excepción sin
 * fecha se renueva sola para siempre y deja de ser una decisión.
 *
 * Uso:
 *   node scripts/auditar.mjs             # solo dependencias de producción
 *   node scripts/auditar.mjs --dev       # incluye devDependencies (informativo)
 */
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const INCLUIR_DEV = process.argv.includes('--dev');
const BLOQUEAN = new Set(['high', 'critical']);

function auditar() {
  // Va por shell (execSync) y no por execFile: en Windows npm es `npm.cmd` y
  // desde Node 20.12 spawn se niega a ejecutar .cmd sin shell. El comando es
  // una constante, no se interpola nada de fuera.
  const cmd = `npm audit --json${INCLUIR_DEV ? '' : ' --omit=dev'}`;
  try {
    // `npm audit` sale con código != 0 cuando encuentra algo, así que el JSON
    // llega por stdout junto con el "error". Se lee igual.
    return execSync(cmd, { cwd: RAIZ, encoding: 'utf8', stdio: 'pipe' });
  } catch (e) {
    if (e.stdout) return e.stdout;
    throw e;
  }
}

const reporte = JSON.parse(auditar());
const excepciones = JSON.parse(
  readFileSync(resolve(RAIZ, 'audit-excepciones.json'), 'utf8'),
).excepciones;

const hoy = new Date().toISOString().slice(0, 10);
const hallazgos = new Map();

for (const [paquete, v] of Object.entries(reporte.vulnerabilities ?? {})) {
  for (const via of v.via ?? []) {
    if (typeof via !== 'object') continue;
    hallazgos.set(String(via.source), {
      paquete,
      severidad: via.severity ?? v.severity,
      titulo: via.title,
      url: via.url,
    });
  }
}

const bloqueantes = [];
const perdonados = [];
const caducadas = [];
const porCaducar = [];

// Aviso anticipado (H-11). El informe pedía "poner un recordatorio" para
// revisarlas antes de que venzan; un recordatorio en la cabeza de alguien no
// es un control. Esto lo dice el propio CI, cada lunes con el cron, desde 30
// días antes: da tiempo a decidir si se renueva o se cambia la dependencia,
// en vez de encontrarse el build en rojo el día del vencimiento.
const DIAS_AVISO = 30;
const limiteAviso = new Date(Date.now() + DIAS_AVISO * 86400000)
  .toISOString()
  .slice(0, 10);

for (const [id, h] of hallazgos) {
  const exc = excepciones[id];
  if (!exc) {
    if (BLOQUEAN.has(h.severidad)) bloqueantes.push({ id, ...h });
    continue;
  }
  if (exc.caduca < hoy) caducadas.push({ id, ...h, caduca: exc.caduca });
  else {
    perdonados.push({ id, ...h, caduca: exc.caduca });
    if (exc.caduca <= limiteAviso) porCaducar.push({ id, ...h, caduca: exc.caduca });
  }
}

// Una excepción que ya no corresponde a ninguna vulnerabilidad real es basura:
// se arregló la dependencia y nadie limpió la lista.
const obsoletas = Object.keys(excepciones).filter((id) => !hallazgos.has(id));

const linea = (h) => `  · [${h.severidad}] ${h.paquete} — ${h.titulo} (${h.id})`;

if (perdonados.length) {
  console.log(`Excepciones vigentes (${perdonados.length}):`);
  perdonados.forEach((h) => console.log(`${linea(h)} — caduca ${h.caduca}`));
}
if (obsoletas.length) {
  console.log(
    `\nExcepciones que ya no aplican y hay que borrar: ${obsoletas.join(', ')}`,
  );
}
if (porCaducar.length) {
  console.log(
    `
AVISO: ${porCaducar.length} excepción(es) caducan en menos de ${DIAS_AVISO} días:`,
  );
  porCaducar.forEach((h) => console.log(`${linea(h)} — caduca ${h.caduca}`));
  console.log(
    '  Hay que decidir antes de esa fecha: renovar con justificación nueva,',
  );
  console.log(
    '  o cambiar la dependencia. Ver docs/audit-excepciones.md.',
  );
}
if (caducadas.length) {
  console.log(`\nExcepciones CADUCADAS (${caducadas.length}):`);
  caducadas.forEach((h) => console.log(`${linea(h)} — venció ${h.caduca}`));
  console.log('  Revisa docs/audit-excepciones.md: arreglar o renovar con motivo.');
}
if (bloqueantes.length) {
  console.log(`\nVulnerabilidades NUEVAS de severidad alta (${bloqueantes.length}):`);
  bloqueantes.forEach((h) => console.log(linea(h)));
}

if (bloqueantes.length || caducadas.length) {
  console.log('\nAuditoría FALLIDA.');
  process.exit(1);
}
console.log(
  `\nAuditoría OK${INCLUIR_DEV ? ' (incluyendo devDependencies)' : ''}.`,
);
