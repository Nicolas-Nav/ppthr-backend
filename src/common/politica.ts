/**
 * Versión vigente de la Política de Privacidad, del lado del servidor.
 *
 * El registro de consentimiento es la evidencia de licitud del tratamiento
 * (Ley 21.719). Antes la versión aceptada la mandaba el cliente en el body y se
 * guardaba tal cual, así que el registro no probaba nada: no se podía
 * demostrar ante la Agencia qué texto vio realmente el titular (hallazgo
 * F-11). Ahora la estampa el servidor.
 *
 * Debe coincidir con `VERSION_POLITICA` de `ppthr-frontend/src/lib/privacidad.ts`,
 * que es la que se le muestra al usuario. Al publicar una política nueva se
 * agrega acá y allá, y la anterior queda en VERSIONES_CONOCIDAS para poder
 * interpretar los consentimientos ya guardados.
 */
export const VERSION_POLITICA_VIGENTE = '2026-07';

export const VERSIONES_CONOCIDAS = [VERSION_POLITICA_VIGENTE] as const;
