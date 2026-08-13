import { urlSegura } from './log-url';

// F-01: los tokens de un solo uso viajaban en el path y terminaban en texto
// plano en Cloud Logging. Este test existe para que no vuelvan.
describe('urlSegura', () => {
  const TOKEN = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6';

  it.each([
    [`/usuarios/reset/${TOKEN}`, '/reset/[REDACTADO]'],
    [`/usuarios/activacion/${TOKEN}`, '/activacion/[REDACTADO]'],
    [`/encuestas/${TOKEN}`, '/encuestas/[REDACTADO]'],
    [`/encuestas/${TOKEN}/progreso`, '/encuestas/[REDACTADO]/progreso'],
    [`/encuestas/${TOKEN}/informe-ejecutivo`, '/encuestas/[REDACTADO]'],
  ])('redacta %s', (url, esperado) => {
    const seguro = urlSegura(url);
    expect(seguro).not.toContain(TOKEN);
    expect(seguro).toContain(esperado);
  });

  it('no toca las rutas sin credencial', () => {
    expect(urlSegura('/empresas/12')).toBe('/empresas/12');
    expect(urlSegura('/health')).toBe('/health');
    expect(urlSegura('/informes/diagnostico/5/GANTT')).toBe(
      '/informes/diagnostico/5/GANTT',
    );
  });

  it('redacta aunque venga con query string', () => {
    expect(urlSegura(`/encuestas/${TOKEN}?x=1`)).toBe(
      '/encuestas/[REDACTADO]?x=1',
    );
  });
});
