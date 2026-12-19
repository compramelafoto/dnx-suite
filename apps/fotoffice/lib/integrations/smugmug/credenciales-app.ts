/**
 * La clave de la aplicación de SmugMug. Módulo PURO.
 *
 * **No es por institución: es una sola, registrada por DNX.** Cada institución conecta SU cuenta
 * con el baile de OAuth, pero la aplicación que firma los pedidos es siempre la misma, igual que
 * el cliente de Google de las otras integraciones.
 *
 * `SMUGMUG_API_KEY` ya existía y la usa `lib/smugmug/cliente.ts` para leer lo público. El
 * secreto (`SMUGMUG_API_SECRET`) es lo nuevo: sin él no se puede firmar nada, y por lo tanto no
 * se puede conectar ninguna cuenta ni escribir un solo álbum.
 */

export const SMUGMUG_API_KEY_ENV = "SMUGMUG_API_KEY";
export const SMUGMUG_API_SECRET_ENV = "SMUGMUG_API_SECRET";

export type CredencialesDeLaApp = { consumerKey: string; consumerSecret: string };

/**
 * Las dos mitades o ninguna: con la clave sin el secreto se puede leer lo público, pero no
 * firmar. Devolver media credencial haría que el botón «Conectar» fallara con un error de
 * SmugMug que nadie puede diagnosticar mirando la pantalla.
 */
export function leerCredencialesDeLaApp(
  env: NodeJS.ProcessEnv = process.env,
): CredencialesDeLaApp | null {
  const consumerKey = env[SMUGMUG_API_KEY_ENV]?.trim();
  const consumerSecret = env[SMUGMUG_API_SECRET_ENV]?.trim();
  if (!consumerKey || !consumerSecret) return null;
  return { consumerKey, consumerSecret };
}
