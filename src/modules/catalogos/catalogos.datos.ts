// Tipos de catálogo que alimentan los selects del formulario de empresa.
export const TIPOS_CATALOGO = ['SECTOR', 'AREA_SERVICIO', 'INDUSTRIA'] as const;

export type TipoCatalogo = (typeof TIPOS_CATALOGO)[number];

// Valores iniciales (sin el centinela "Otro"/"Otra", que lo agrega el front).
// El catálogo crece desde aquí a medida que se escriben valores nuevos.
// (El rubro NO usa catálogo: se mantiene como texto libre en la Empresa.)
export const OPCIONES_INICIALES: Record<TipoCatalogo, string[]> = {
  SECTOR: [
    'Comercio',
    'Servicios',
    'Industria y manufactura',
    'Construcción',
    'Agricultura y pesca',
    'Minería',
    'Transporte y logística',
    'Tecnología',
    'Salud',
    'Educación',
    'Turismo y gastronomía',
  ],
  AREA_SERVICIO: [
    'Consultoría',
    'Legal / Jurídico',
    'Contabilidad / Auditoría',
    'Ingeniería',
    'Arquitectura',
    'Marketing / Publicidad',
    'Seguridad y vigilancia',
    'Aseo y servicios generales',
    'Arriendo / servicios de maquinaria',
    'Electricidad e instalaciones',
    'Mantención industrial',
    'Ventas / comercialización',
    'Call center / contact center',
    'RR.HH. / EST (suministro de personal)',
    'Logística / bodegaje',
  ],
  INDUSTRIA: [
    'Minería',
    'Energía',
    'Construcción',
    'Industria / Manufactura',
    'Agroindustria / Agrícola / Pesca',
    'Retail / Comercio',
    'Servicios financieros',
    'Salud',
    'Sector público',
    'Transversal / Varias industrias',
  ],
};

// Normaliza un valor NUEVO escrito a mano: colapsa espacios, primera letra en
// mayúscula y el resto en minúscula (ej. "  VENTA de PAN " → "Venta de pan").
export function normalizarValor(valor: string): string {
  const limpio = valor.trim().replace(/\s+/g, ' ');
  if (!limpio) return '';
  return limpio.charAt(0).toUpperCase() + limpio.slice(1).toLowerCase();
}
