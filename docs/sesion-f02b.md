# Sesión: cookies, refresh rotativo y CSRF (F-02b)

Notas de las decisiones que no se ven leyendo el código, para que nadie las
deshaga sin saber qué sostenían.

## Por qué cookies

Antes el JWT vivía en `localStorage` y el frontend lo decodificaba para saber el
rol y el `clienteSuiteId`. Cualquier script que llegara a ejecutarse en la página
podía leerlo y llevárselo: un solo XSS entregaba la sesión completa. Una cookie
`HttpOnly` no es accesible desde JavaScript, así que ese mismo XSS ya no la
alcanza.

El precio es que **el navegador manda la cookie solo**, que es justo lo que
habilita el CSRF. Antes no existía el problema porque la cabecera `Authorization`
hay que ponerla a mano.

## El detalle que condiciona todo: los dos dominios

En producción el frontend y el backend son dos servicios de Cloud Run con
dominios distintos (`ppthr-frontend-….run.app` y `ppthr-backend-….run.app`). Eso
tiene tres consecuencias encadenadas:

1. Toda llamada a la API es *cross-site*, así que la cookie necesita
   `SameSite=None; Secure` o el navegador no la manda.
2. `SameSite=None` es exactamente la configuración que un ataque CSRF necesita.
3. **El "double submit cookie" clásico no sirve.** Ese patrón asume que el
   cliente puede leer la cookie de CSRF con `document.cookie`, pero la cookie
   pertenece al dominio del backend y la página corre en el del frontend: no la
   ve.

Por eso el token CSRF se entrega **en el cuerpo** de `/auth/login` y
`/auth/session`, y el frontend lo guarda en memoria. Un atacante no puede
obtenerlo: CORS le impide leer esas respuestas, y la cookie es de otro origen.

En local no hay nada de esto: todo pasa por el rewrite de Next, es mismo origen
y la cookie va `Lax`.

## Las dos barreras de `CsrfGuard`

1. **`Origin`.** Lo pone el navegador y una página no puede falsificarlo. Si
   llega y no está en la lista de CORS, se rechaza.
2. **Token.** La cookie `ppthr_csrf` tiene que coincidir con la cabecera
   `X-CSRF-Token`.

Son independientes a propósito: la primera cubre las peticiones con origen
declarado, la segunda el resto.

## Rotación con detección de reuso

Cada renovación revoca el refresh usado y emite otro. Si alguna vez llega uno ya
revocado significa que dos partes tienen el mismo token —o sea, se filtró— y no
hay forma de distinguir al usuario legítimo del atacante. Se revoca **toda** la
familia y ambos vuelven a entrar con contraseña. Es molesto una vez; lo
contrario deja al atacante renovando su sesión indefinidamente.

## El token CSRF no rota en el refresh

Se conserva el mismo valor mientras dure la sesión. Rotarlo no aporta seguridad
—solo sirve acompañado de la cookie de sesión— y rompe el caso de varias
pestañas: si en una se renueva, la otra se queda con el valor viejo en memoria y
su siguiente guardado falla con 403 sin motivo visible para el usuario. El
frontend además reintenta una vez tras releer `/auth/session`, por si la sesión
se reabre en otra pestaña.

## Por qué el header `Bearer` sigue aceptándose

`JwtStrategy` acepta la cookie y, si no está, la cabecera `Authorization`. No es
un descuido:

- Los e2e montan sesiones sin simular un navegador.
- Permite desplegar backend y frontend sin que las sesiones abiertas se corten
  en el salto.

Si en algún momento se quiere cerrar esa puerta, el sitio es `extraerToken()` en
`jwt.strategy.ts`, y hay que revisar antes los specs que usan `crearUsuarioYLoguear`.

## Duraciones

| Token | Dura | Se puede revocar |
|---|---|---|
| Access (JWT, cookie `ppthr_sesion`) | 15 min | No de golpe; se deja vencer |
| Refresh (cookie `ppthr_refresh`, `path=/auth`) | 7 días | Sí, está en BD hasheado |

El access es corto porque no se puede revocar; el refresh puede durar más
justamente porque sí. Al cambiar la contraseña se sube `tokenVersion` (mata los
access, que `JwtStrategy` valida contra la BD) **y** se revocan los refresh: sin
lo segundo, quien tuviera uno seguiría renovando después del cambio.
