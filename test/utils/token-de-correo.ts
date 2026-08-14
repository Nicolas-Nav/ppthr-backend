/**
 * Saca el token de un solo uso del enlace que salió por correo.
 *
 * Desde F-01b la base guarda solo el hash SHA-256 de los tokens de activación
 * y de restablecimiento, así que los tests ya no pueden leerlos de la BD: el
 * único lugar donde existe el token en claro es el enlace que se le mandó al
 * usuario. Esto lo extrae del mock de CorreosService, que es exactamente lo
 * que haría la persona al abrir su correo.
 *
 * El mock se tipa con argumentos `unknown[]` a propósito: un `jest.fn()` pelado
 * es `any` y al indexarlo se pierde toda la verificación de tipos.
 */
export type MockDeCorreo = jest.Mock<Promise<void>, unknown[]>;

export function tokenDelUltimoCorreo(
  mock: MockDeCorreo,
  indiceUrl: number,
  segmento: string,
): string {
  const llamadas = mock.mock.calls;
  const ultima = llamadas[llamadas.length - 1];
  if (!ultima) {
    throw new Error('No se envió ningún correo con el enlace');
  }
  const url = ultima[indiceUrl];
  if (typeof url !== 'string') {
    throw new Error(`El argumento ${indiceUrl} del correo no es una URL`);
  }
  // El token va tras '#', no tras '/' (H-01): el fragmento no llega al
  // servidor, así que no queda en los logs de petición.
  const token = url.split(`/${segmento}#`)[1];
  if (!token) {
    throw new Error(
      `El enlace no contiene un token tras /${segmento}#: ${url}`,
    );
  }
  return token;
}
