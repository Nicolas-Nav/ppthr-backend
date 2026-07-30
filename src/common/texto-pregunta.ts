// Algunas preguntas del banco traen una ayuda en HTML dentro del mismo texto,
// por ejemplo:
//   "¿...posición competitiva (P25/P50/P75)?<br><span ...>P25 = ...</span>"
// Devuelve solo el enunciado limpio (sin etiquetas), para no filtrar HTML crudo
// a los informes, al contexto de Claude ni al panel de reportes.
export function limpiarTextoPregunta(texto: string): string {
  const i = texto.search(/<[a-z/!]/i);
  const base = i === -1 ? texto : texto.slice(0, i);
  const limpio = base
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return limpio || texto;
}
