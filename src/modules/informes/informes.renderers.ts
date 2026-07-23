// Barrel de los renderers de informes. La implementación vive en renderers/:
// shared.ts (marca/helpers), ejecutivo.ts (PDF), hoja-ruta.ts (PPTX), gantt.ts (XLSX).
export * from './renderers/shared';
export * from './renderers/ejecutivo';
export * from './renderers/hoja-ruta';
export * from './renderers/gantt';
