import { urlSegura } from './log-url';

// F-01: los tokens de un solo uso viajaban en el path y terminaban en texto
// plano en Cloud Logging. Con H-01 salieron de la URL, pero esto se mantiene
// como red de seguridad: si mañana alguien vuelve a meter un token en una
// ruta, se sigue redactando.
describe('urlSegura', () => {
  const HEX = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6';
  const UUID = '8a12ff2c-26f6-4f54-a282-116384839c7f';

  it.each([
    [`/usuarios/reset/${HEX}`, HEX],
    [`/usuarios/activacion/${HEX}`, HEX],
    [`/encuestas/${UUID}`, UUID],
    [`/encuestas/${UUID}/progreso`, UUID],
    // Aunque la ruta sea nueva y nadie la haya previsto: se redacta por la
    // FORMA del valor, no por la palabra que lo precede.
    [`/una/ruta/inventada/${HEX}`, HEX],
    [`/x?token=${HEX}`, HEX],
  ])('redacta el token de %s', (url, token) => {
    const seguro = urlSegura(url);
    expect(seguro).not.toContain(token);
    expect(seguro).toContain('[REDACTADO]');
  });

  it('no toca las rutas sin credencial', () => {
    expect(urlSegura('/empresas/12')).toBe('/empresas/12');
    expect(urlSegura('/health')).toBe('/health');
    expect(urlSegura('/informes/diagnostico/5/GANTT')).toBe(
      '/informes/diagnostico/5/GANTT',
    );
  });

  it('no mangla los nombres de ruta, que es lo que hacía la versión anterior', () => {
    // Antes redactaba el segmento siguiente a "encuestas" fuera lo que fuera,
    // así que escribía "/encuestas/[REDACTADO]/progreso" y el log dejaba de
    // decir a qué ruta se había llamado.
    expect(urlSegura('/encuestas/diagnostico/progreso')).toBe(
      '/encuestas/diagnostico/progreso',
    );
    expect(urlSegura('/usuarios/reset')).toBe('/usuarios/reset');
    expect(urlSegura('/usuarios/activacion')).toBe('/usuarios/activacion');
    expect(urlSegura('/encuestas/diagnostico/informe-ejecutivo/estado')).toBe(
      '/encuestas/diagnostico/informe-ejecutivo/estado',
    );
  });

  it('conserva el resto de la query', () => {
    expect(urlSegura(`/x?a=1&token=${HEX}&b=2`)).toBe(
      '/x?a=1&token=[REDACTADO]&b=2',
    );
  });
});
