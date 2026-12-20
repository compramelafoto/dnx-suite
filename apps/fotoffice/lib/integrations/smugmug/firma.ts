/**
 * La firma OAuth 1.0a de SmugMug: HMAC-SHA1, y **siempre en el encabezado `Authorization`**.
 * Módulo PURO: sin red, sin base y sin `server-only`, para poder probarlo contra vectores.
 *
 * **Por qué existe este archivo y no una librería.** La mayoría de las librerías de OAuth 1.0a
 * ponen los parámetros `oauth_*` en la dirección por omisión. Con eso los pedidos de lectura de
 * SmugMug **andan**, y **todas** las escrituras y subidas fallan: es el error más reportado de
 * esta API (verificado el 09/12/2026, ver el diseño de SmugMug). Acá la firma sale como una
 * cadena para el encabezado y no hay forma de que termine en la dirección.
 *
 * **Por qué HMAC-SHA1 y no PLAINTEXT.** El subidor de SmugMug rechaza `PLAINTEXT`.
 *
 * **El cuerpo no se firma.** En las subidas el archivo va como cuerpo crudo y no entra en la
 * cadena base: lo protege el `Content-MD5`. Por eso esta función no recibe el cuerpo.
 *
 * Probado contra el vector del apéndice A.5.1 de OAuth Core 1.0a (`photos.example.net`), que
 * tiene que dar `tR3+Ty81lMeYAr/Fid0kMTYa/WM=`. Ver `firma.test.ts`.
 */
import { createHmac, randomBytes } from "node:crypto";

/** Los métodos que usa la integración. */
export type MetodoFirmado = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

/**
 * La codificación de la especificación (RFC 3986): sólo `A-Z a-z 0-9 - . _ ~` pasan enteros.
 *
 * `encodeURIComponent` deja pasar `!*'()`, que para OAuth sí hay que codificar. Un solo
 * carácter mal codificado cambia la cadena base y la firma deja de valer, sin ningún mensaje
 * que lo explique del otro lado.
 */
export function porcentaje(valor: string): string {
  return encodeURIComponent(valor).replace(
    /[!*'()]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/**
 * La dirección como entra en la cadena base: sin parámetros, sin ancla, el origen en minúsculas
 * y sin el puerto cuando es el de siempre (80 para http, 443 para https).
 */
export function urlParaFirmar(url: string): string {
  const u = new URL(url);
  const esquema = u.protocol.toLowerCase();
  const puertoDeSiempre =
    (esquema === "http:" && (u.port === "80" || u.port === "")) ||
    (esquema === "https:" && (u.port === "443" || u.port === ""));
  const autoridad = puertoDeSiempre ? u.hostname.toLowerCase() : `${u.hostname.toLowerCase()}:${u.port}`;
  return `${esquema}//${autoridad}${u.pathname}`;
}

/**
 * Los parámetros ordenados y pegados, como pide la especificación: se codifica primero, se
 * ordena después por nombre y, a igual nombre, por valor.
 */
export function normalizarParametros(pares: readonly (readonly [string, string])[]): string {
  return pares
    .map(([k, v]) => [porcentaje(k), porcentaje(v)] as const)
    .sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) : a[0] < b[0] ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
}

/**
 * La cadena base: método, dirección y parámetros, cada tramo codificado y unido con `&`.
 *
 * Entran los parámetros de la dirección **y** los `oauth_*`. Los de la dirección se leen de la
 * `url` que se pasa: por eso quien llama no tiene que repetirlos.
 */
export function cadenaBase(
  metodo: string,
  url: string,
  oauth: readonly (readonly [string, string])[],
): string {
  const deLaDireccion: (readonly [string, string])[] = [];
  for (const [k, v] of new URL(url).searchParams) deLaDireccion.push([k, v] as const);

  return [
    metodo.toUpperCase(),
    porcentaje(urlParaFirmar(url)),
    porcentaje(normalizarParametros([...deLaDireccion, ...oauth])),
  ].join("&");
}

/**
 * HMAC-SHA1 en base64. La clave son los dos secretos unidos por `&`, **siempre con el `&`**
 * aunque todavía no haya token: sin él la firma del primer paso del baile no valida.
 */
export function firmarHmacSha1(
  base: string,
  consumerSecret: string,
  tokenSecret: string | null | undefined,
): string {
  const clave = `${porcentaje(consumerSecret)}&${porcentaje(tokenSecret ?? "")}`;
  return createHmac("sha1", clave).update(base, "utf8").digest("base64");
}

export type EntradaDeFirma = {
  metodo: MetodoFirmado;
  /** La dirección completa, con sus parámetros: entran en la firma. */
  url: string;
  consumerKey: string;
  consumerSecret: string;
  /** El token de acceso, o el temporal del baile. `null` en el primer paso. */
  token?: string | null;
  tokenSecret?: string | null;
  /** Sólo en el primer paso del baile: a dónde vuelve SmugMug. */
  callback?: string;
  /** Sólo en el tercer paso: el código que SmugMug devuelve al autorizar. */
  verifier?: string;
  /** Para las pruebas. En producción se inventan. */
  nonce?: string;
  timestamp?: string;
};

/**
 * El valor del encabezado `Authorization`, listo para mandar.
 *
 * Devuelve una cadena y no un objeto de parámetros a propósito: así no hay manera de que quien
 * llama los pegue en la dirección «porque era más cómodo».
 */
export function encabezadoDeFirma(entrada: EntradaDeFirma): string {
  const nonce = entrada.nonce ?? randomBytes(16).toString("hex");
  const timestamp = entrada.timestamp ?? String(Math.floor(Date.now() / 1000));

  const oauth: (readonly [string, string])[] = [
    ["oauth_consumer_key", entrada.consumerKey],
    ["oauth_nonce", nonce],
    ["oauth_signature_method", "HMAC-SHA1"],
    ["oauth_timestamp", timestamp],
    ["oauth_version", "1.0"],
  ];
  if (entrada.token) oauth.push(["oauth_token", entrada.token]);
  if (entrada.callback) oauth.push(["oauth_callback", entrada.callback]);
  if (entrada.verifier) oauth.push(["oauth_verifier", entrada.verifier]);

  const firma = firmarHmacSha1(
    cadenaBase(entrada.metodo, entrada.url, oauth),
    entrada.consumerSecret,
    entrada.tokenSecret,
  );

  const partes = [...oauth, ["oauth_signature", firma] as const]
    .map(([k, v]) => `${porcentaje(k)}="${porcentaje(v)}"`)
    .sort();
  return `OAuth ${partes.join(", ")}`;
}
