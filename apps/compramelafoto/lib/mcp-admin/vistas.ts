/**
 * Lo único que puede leer la consulta libre: vistas que nombran una por una las columnas permitidas.
 * Una columna nueva de la base no aparece hasta que se agrega acá y se vuelve a correr
 * `scripts/mcp-admin-vistas-sql.ts`.
 *
 * Las vistas leen con los permisos de su dueño; el rol de consulta no tiene acceso a `public`.
 * La que esconde filas (tiene `WHERE`) lleva `security_barrier`, para que una consulta no pueda
 * espiarlas antes del filtro. Las demás sólo esconden columnas y no lo necesitan.
 */
import { LOOKS_LIKE_SCHOOL_ALBUM_IDS } from "@/lib/album-cleanup/purge-rules";

export type Columna = { nombre: string; expr: string; descripcion: string };
export type Vista = { nombre: string; descripcion: string; desde: string; columnas: Columna[] };

export const ESQUEMA = "clf_consulta";
export const ROL = "clf_consulta_ro";

const col = (nombre: string, expr: string, descripcion: string): Columna => ({ nombre, expr, descripcion });

/** Prisma guarda UTC sin zona. */
const enArgentina = (campo: string) => `(${campo} AT TIME ZONE 'UTC') AT TIME ZONE 'America/Argentina/Buenos_Aires'`;
const fecha = (nombre: string, campo: string, descripcion: string) => col(nombre, enArgentina(campo), descripcion);
const creado = (descripcion = "creación") => fecha("creado_ar", '"createdAt"', descripcion);

/**
 * En ARS casi todos los montos se guardan en pesos enteros, aunque el campo termine en `Cents`; en otra
 * moneda son su unidad mínima y no se mezclan. Excepciones, en centavos de verdad:
 * `PreCompraOrder.totalCents` y `VideoAsset.priceCents`.
 */
const pesos = (nombre: string, campo: string, moneda: string, descripcion: string) =>
  col(nombre, `CASE WHEN ${moneda} = 'ARS' THEN ${campo} END`, `${descripcion} (vacío si no es en ARS)`);

/** Sólo de quienes venden, y nunca si adentro hay un correo o un teléfono. */
const nombrePublico = (campo: string) =>
  `CASE WHEN "role" IN ('PHOTOGRAPHER', 'LAB', 'LAB_PHOTOGRAPHER') AND ${campo} NOT LIKE '%@%'` +
  ` AND length(regexp_replace(${campo}, '[^0-9]', '', 'g')) < 6 THEN ${campo} END`;

const DIA = "(0?[1-9]|[12][0-9]|3[01])";
const MES = "(0?[1-9]|1[0-2])";
/**
 * Las fechas que respeta `tapar.ts`. Mientras se tapan los números, sus guiones pasan a ser el carácter
 * de control 2, sus barras el 3 y los bordes el 1: así no se juntan con las cifras de al lado.
 */
const FECHAS: ReadonlyArray<[patron: string, reemplazo: string]> = [
  ["(?<![0-9])((?:19|20)[0-9]{2})-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])(?![-.]?[0-9])", String.raw`E'\x01\\1\x02\\2\x02\\3\x01'`],
  [`(?<![0-9])${DIA}-${MES}-((?:19|20)[0-9]{2})(?![-.]?[0-9])`, String.raw`E'\x01\\1\x02\\2\x02\\3\x01'`],
  [`(?<![0-9])${DIA}/${MES}/([0-9]{4}|[0-9]{2})(?![0-9])`, String.raw`E'\x01\\1\x03\\2\x03\\3\x01'`],
  [`(?<![0-9])${DIA}/${MES}(?![0-9])`, String.raw`E'\x01\\1\x03\\2\x01'`],
];

/** Texto del fotógrafo sin correos ni teléfonos (8 cifras o más, como en `tapar.ts`, salvo las fechas). */
const sinContacto = (campo: string) => {
  const limpio = String.raw`translate(${campo}, E'\x01\x02\x03', '')`;
  const sinCorreos = `regexp_replace(${limpio}, '[^[:space:]]+@[^[:space:]]+', '[correo]', 'g')`;
  const conFechas = FECHAS.reduce((expr, [patron, reemplazo]) => `regexp_replace(${expr}, '${patron}', ${reemplazo}, 'g')`, sinCorreos);
  const tapado = `regexp_replace(${conFechas}, '[0-9]([[:space:]()./-]{0,9}[0-9]){7,}', '[número]', 'g')`;
  return String.raw`translate(${tapado}, E'\x02\x03\x01', '-/')`;
};

/**
 * El final al azar del código (`-xxxxxxxx`) no se tapa: junto con una fecha del título parece un teléfono.
 * Tiene que llevar alguna letra: 8 cifras solas pueden ser un teléfono de verdad.
 */
const FINAL_DE_CODIGO = "'-(?=[0-9]{0,7}[a-f])[0-9a-f]{8}$'";
const codigoSinContacto = (campo: string) =>
  `${sinContacto(`regexp_replace(${campo}, ${FINAL_DE_CODIGO}, '')`)} || coalesce(substring(${campo} from ${FINAL_DE_CODIGO}), '')`;

/** Igual que `esEscolar` de `limpieza.ts`. Si cambia la lista, hay que volver a aplicar las vistas. */
const ES_ESCOLAR =
  `coalesce("schoolId" IS NOT NULL OR "mode" = 'SCHOOL' OR "type" = 'SCHOOL'` +
  ` OR "id" IN (${LOOKS_LIKE_SCHOOL_ALBUM_IDS.join(", ")}), false)`;

const id = col("id", '"id"', "número");
const albumId = col("album_id", '"albumId"', "albumes.id");
const prueba = col("es_prueba", '"isTest"', "de prueba: excluir de los números");

export const VISTAS: readonly Vista[] = [
  {
    nombre: "usuarios",
    descripcion: "cuentas registradas, sin datos de contacto",
    desde: 'public."User"',
    columnas: [
      id,
      col("rol", '"role"', "PHOTOGRAPHER, LAB, LAB_PHOTOGRAPHER, CUSTOMER, ORGANIZER, SCHOOL_ORGANIZER, ADMIN, etc."),
      col("nombre", nombrePublico('"name"'), "sólo fotógrafos y laboratorios"),
      col("estudio", nombrePublico('"companyName"'), "sólo fotógrafos y laboratorios"),
      creado("registro"),
      fecha("ultimo_ingreso_ar", '"lastLoginAt"', "último inicio de sesión"),
      col("bloqueado", '"isBlocked"', "sí/no"),
      col("ciudad", '"city"', "ciudad"),
      col("provincia", '"province"', "provincia"),
      col("pais", '"country"', "país"),
      col("mercado_pago_conectado", '"mpConnectedAt" IS NOT NULL', "conectó Mercado Pago"),
      col("correo_verificado", '"emailVerifiedAt" IS NOT NULL', "verificó su correo"),
    ],
  },
  {
    nombre: "albumes",
    descripcion: "álbumes de fotos",
    desde: 'public."Album"',
    columnas: [
      id,
      col("fotografo_id", '"userId"', "usuarios.id del dueño"),
      col("titulo", sinContacto('"title"'), "escrito por el fotógrafo"),
      col("codigo", codigoSinContacto('"publicSlug"'), "código de la dirección pública; puede venir tapado en parte: para identificar un álbum usá el id"),
      creado(),
      fecha("evento_ar", '"eventDate"', "fecha del evento"),
      fecha("vence_ar", '"expiresAt"', "vencimiento"),
      fecha("borrado_ar", '"deletedAt"', "vacío si no se borró"),
      col("tipo", '"type"', "WEDDING, BIRTHDAY, GRADUATION, SPORTS, SCHOOL, OTHER, etc.; puede estar vacío"),
      col("modo", '"mode"', "SIMPLE, EVENT, SCHOOL o COLLABORATIVE"),
      col("ciudad", '"city"', "ciudad"),
      col("escuela_id", '"schoolId"', "escuela vinculada"),
      col("es_escolar", ES_ESCOLAR, "sí/no; también los que no tienen escuela vinculada"),
      col("evento_id", '"eventId"', "evento colaborativo vinculado"),
      col("es_publico", '"isPublic"', "sí/no"),
      col("oculto", '"isHidden"', "sí/no"),
      prueba,
      col("seguridad_selfie", '"hiddenPhotosEnabled"', "seguridad por selfie encendida: fotos ocultas hasta que el cliente se identifica"),
      pesos("precio_digital_pesos", '"digitalPhotoPriceCents"', '"currency"', "precio base de una foto digital, sin el recargo de la plataforma"),
      col("limpieza", '"cleanupStatus"', "borrado de archivos: NONE, PENDING, PROCESSING, COMPLETED, COMPLETED_WITH_REFERENCES, BLOCKED_PRINT, FAILED"),
    ],
  },
  {
    nombre: "pedidos",
    descripcion: "pedidos hechos en un álbum (digitales, impresos y videos)",
    desde: 'public."Order"',
    columnas: [
      id,
      albumId,
      col("estado", '"status"', "PENDING, PAID, CANCELED, REFUNDED o FAILED; venta = PAID"),
      pesos("total_pesos", '"totalCents"', '"currency"', "lo que paga el cliente"),
      pesos("comision_plataforma_pesos", '"platformCommissionCents"', '"currency"', "comisión de ComprameLaFoto"),
      pesos("recargo_extension_pesos", '"extensionSurchargeCents"', '"currency"', "recargo por álbum extendido"),
      col("moneda", '"currency"', "ARS u otra"),
      col("origen", '"origin"', "STANDARD_CHECKOUT, PREVENTA_PACK o PACK_REDEMPTION (canje de una preventa)"),
      col(
        "preventa_id",
        // En los demás pedidos ese campo guarda otras referencias (un borrador, la clave del carrito).
        `CASE WHEN "origin" = 'PREVENTA_PACK' AND "preCompraPaymentRef" ~ '^[0-9]{1,9}$' THEN "preCompraPaymentRef"::int END`,
        "preventas.id, sólo en la compra de una preventa; no es un número de pedido",
      ),
      prueba,
      creado("creación; no hay fecha de pago"),
      fecha("entregado_ar", '"digitalDeliveredAt"', "entrega de las digitales"),
    ],
  },
  {
    nombre: "pedido_items",
    descripcion: "renglones de cada pedido; para excluir los de prueba (es_prueba), unir con pedidos por pedido_id",
    desde: 'public."OrderItem" i LEFT JOIN public."Order" o ON o."id" = i."orderId"',
    columnas: [
      col("id", 'i."id"', "número"),
      col("pedido_id", 'i."orderId"', "pedidos.id"),
      col("foto_id", 'i."photoId"', "número de foto"),
      col("tipo", 'i."productType"', "DIGITAL, PRINT o FRAME"),
      col("tamano", 'i."size"', "tamaño de la impresión"),
      col("cantidad", 'i."quantity"', "unidades"),
      pesos("precio_pesos", 'i."priceCents"', 'o."currency"', "precio unitario"),
      pesos("subtotal_pesos", 'i."subtotalCents"', 'o."currency"', "subtotal"),
    ],
  },
  {
    nombre: "pedidos_impresion",
    descripcion: "pedidos de impresión. Algunos son copia de un pedido de álbum, la misma venta: para sumar ventas, excluilos (NOT es_copia_de_pedido). No tiene es_prueba ni con qué unirla a pedidos: puede incluir pruebas",
    desde: 'public."PrintOrder"',
    columnas: [
      id,
      col("fotografo_id", '"photographerId"', "usuarios.id"),
      col("laboratorio_id", '"labId"', "número de laboratorio (no es usuarios.id)"),
      col("estado", '"status"', "CREATED, IN_PRODUCTION, READY, READY_TO_PICKUP, SHIPPED, DELIVERED, CANCELED o RETIRED"),
      col("estado_pago", '"paymentStatus"', "PENDING, PAID, FAILED o REFUNDED"),
      col("tipo", '"orderType"', "DIGITAL, PRINT o COMBO"),
      // La misma regla que `impresionesPagadas` de `ventas.ts`.
      col("es_copia_de_pedido", `EXISTS (SELECT 1 FROM unnest("tags") AS t WHERE starts_with(t, 'ALBUM_ORDER:'))`, "sí/no: copia para imprimir de un pedido de álbum"),
      pesos("total_pesos", '"total"', '"currency"', "total"),
      pesos("comision_plataforma_pesos", '"platformCommission"', '"currency"', "comisión de ComprameLaFoto"),
      col("moneda", '"currency"', "ARS u otra"),
      creado(),
      fecha("cambio_estado_ar", '"statusUpdatedAt"', "último cambio de estado"),
    ],
  },
  {
    nombre: "preventas",
    descripcion: "compras de preventa. Cada una es la misma venta que su pedido: no sumar las dos (se unen por pedidos.preventa_id)",
    desde: 'public."PreCompraOrder" p LEFT JOIN public."Album" a ON a."id" = p."albumId"',
    columnas: [
      col("id", 'p."id"', "número"),
      col("album_id", 'p."albumId"', "albumes.id"),
      col("estado", 'p."status"', "CREATED (sin pagar), PAID_HELD (pagada) o CANCELED"),
      pesos("total_pesos", 'p."totalCents" / 100', 'a."currency"', "total"),
      col("es_prueba", 'p."isTest"', prueba.descripcion),
      fecha("creado_ar", 'p."createdAt"', "creación"),
    ],
  },
  {
    nombre: "packs",
    descripcion: "packs que ofrece cada álbum",
    desde: 'public."AlbumPack" p LEFT JOIN public."Album" a ON a."id" = p."albumId"',
    columnas: [
      col("id", 'p."id"', "código"),
      col("album_id", 'p."albumId"', "albumes.id"),
      col("nombre", sinContacto('p."name"'), "escrito por el fotógrafo"),
      pesos("precio_pesos", 'p."price"', 'a."currency"', "precio base, sin el recargo de la plataforma"),
      col("tipo", 'p."packType"', "DIGITAL, PRINT o SCHOOL_FOLDER"),
      col("etapa", 'p."availabilityPhase"', "PRE_UPLOAD (preventa), POST_UPLOAD o ALWAYS"),
      col("activo", 'p."isActive"', "sí/no"),
      fecha("creado_ar", 'p."createdAt"', "creación"),
    ],
  },
  {
    nombre: "fotos_por_dia",
    descripcion: "fotos subidas por álbum y día, sin contar las quitadas; conviene filtrar por album_id",
    desde: 'public."Photo" WHERE NOT "isRemoved" GROUP BY 1, 2',
    columnas: [
      albumId,
      col("dia_ar", `(${enArgentina('"createdAt"')})::date`, "día de subida"),
      col("cantidad", 'count("id")', "fotos subidas"),
      col("analizadas", `count("id") FILTER (WHERE "analysisStatus" = 'DONE')`, "con el análisis terminado"),
      col("con_error", `count("id") FILTER (WHERE "analysisStatus" = 'ERROR')`, "con error de análisis"),
    ],
  },
  {
    nombre: "videos",
    descripcion: "videos de los álbumes",
    desde: 'public."VideoAsset"',
    columnas: [
      id,
      albumId,
      col("precio_centavos", '"priceCents"', "precio base en CENTAVOS, no en pesos: 1000000 = $10.000"),
      col("en_venta", '"sellEnabled"', "sí/no"),
      col("estado", '"processingStatus"', "PENDING, UPLOADED, PROCESSING, READY, FAILED o EXPIRED"),
      col("duracion_segundos", '"durationSeconds"', "duración"),
      creado(),
    ],
  },
  {
    nombre: "casos_soporte",
    descripcion: "casos de soporte, sin los textos (para leerlos: ver_caso)",
    desde: 'public."SupportTicket" t LEFT JOIN public."SupportDiagnosis" d ON d."ticketId" = t."id"',
    columnas: [
      col("id", 't."id"', "número"),
      col("estado", 't."status"', "OPEN, IN_PROGRESS, WAITING_CUSTOMER, RESOLVED o CLOSED"),
      fecha("creado_ar", 't."createdAt"', "apertura"),
      fecha("resuelto_ar", 't."resolvedAt"', "resolución"),
      col("pedido_id", 't."orderId"', "pedidos.id"),
      col("pedido_impresion_id", 't."printOrderId"', "pedidos_impresion.id"),
      col("rol", 't."requesterRole"', "quién lo abrió: CUSTOMER, PHOTOGRAPHER, LAB, etc."),
      col("categoria", 'd."categoria"', "según el diagnóstico automático: FALTA_INFO_BOT, SE_ACLARA_CON_DATOS, PROBABLE_ERROR_CODIGO, OPERATIVO, etc."),
    ],
  },
  {
    nombre: "extensiones",
    descripcion: "extensiones del vencimiento de un álbum",
    desde: 'public."AlbumExtension"',
    columnas: [
      id,
      albumId,
      col("dias", '"daysAdded"', "días agregados"),
      col("pedida_por", '"requestedByRole"', "CLIENT_PUBLIC, PHOTOGRAPHER, LAB_PHOTOGRAPHER o ADMIN"),
      creado(),
    ],
  },
  {
    nombre: "comisiones_organizador",
    descripcion: "comisiones para organizadores de escuelas; para excluir las de prueba (es_prueba), unir con pedidos por pedido_id",
    desde: 'public."OrganizerCommission" c LEFT JOIN public."Order" o ON o."id" = c."orderId"',
    columnas: [
      col("id", 'c."id"', "número"),
      col("album_id", 'c."albumId"', "albumes.id"),
      col("pedido_id", 'c."orderId"', "pedidos.id"),
      pesos("monto_pesos", 'c."amount"', 'o."currency"', "comisión"),
      col("porcentaje", 'c."percentage"', "porcentaje aplicado"),
      col("estado", 'c."status"', "PENDING, REQUESTED, PAID, REJECTED o CANCELLED"),
      fecha("creado_ar", 'c."createdAt"', "creación"),
      fecha("pagado_ar", 'c."paidAt"', "pago"),
    ],
  },
  {
    nombre: "visitas",
    descripcion: "pasos de compra y de recomendaciones registrados en el sitio",
    desde: 'public."FunnelVisit"',
    columnas: [
      col("id", '"id"', "código"),
      col("evento", '"event"', "ORDER_CONFIG_VIEW, ORDER_FINAL_VIEW, ORDER_CREATED, PAYMENT_START, PAYMENT_SUCCESS, REFERRAL_…, etc."),
      albumId,
      col("pedido_id", '"orderId"', "pedidos.id"),
      creado("momento"),
    ],
  },
  {
    nombre: "correos",
    descripcion: "correos enviados, sin destinatario ni texto",
    desde: 'public."SentEmailLog"',
    columnas: [
      id,
      col("plantilla", '"templateKey"', "tipo de correo"),
      col("estado", '"status"', "SENT, FAILED, etc."),
      albumId,
      creado("envío"),
    ],
  },
  {
    nombre: "cola_correos",
    descripcion: "correos en espera de envío",
    desde: 'public."EmailQueue"',
    columnas: [
      id,
      col("estado", '"status"', "PENDING, PROCESSING, SENT o FAILED"),
      col("intentos", '"attempts"', "intentos de envío"),
      creado(),
      fecha("programado_ar", '"scheduledFor"', "para cuándo está programado"),
      fecha("enviado_ar", '"sentAt"', "envío"),
    ],
  },
  {
    nombre: "uso_bot",
    descripcion: "uso del DNX Bot por día y persona; para contar mensajes de personas, excluir tipo = 'diagnostico'",
    // El mensaje de un comprador se anota dos veces, en su fila `g:` y en la `ip:` (sólo para limitar);
    // la `ip:` nunca lleva tokens ni costo, así que al sacarla no se pierde nada.
    desde: `public."BotUsageDaily" WHERE "actorKey" NOT LIKE 'ip:%'`,
    columnas: [
      col("plataforma", '"platform"', "plataforma"),
      col("dia", '"day"', "día argentino, como texto AAAA-MM-DD"),
      col(
        "tipo",
        `CASE WHEN "actorKey" LIKE 'u:%' THEN 'usuario' WHEN "actorKey" LIKE 'g:%' THEN 'invitado' WHEN "actorKey" = 'soporte:diagnostico' THEN 'diagnostico' ELSE 'otro' END`,
        "usuario (con sesión), invitado (comprador), diagnostico (análisis automático de casos de soporte, sin tokens anotados) u otro",
      ),
      col("usuario_id", '"userId"', "usuarios.id; vacío si no inició sesión"),
      col("mensajes", '"messages"', "mensajes"),
      col("tokens_entrada", '"inputTokens"', "consumo de entrada"),
      col("tokens_salida", '"outputTokens"', "consumo de salida"),
      col("costo_micro_usd", '"costMicroUsd"', "millonésimas de dólar: 1000000 = 1 USD"),
    ],
  },
  {
    nombre: "analisis_fotos",
    descripcion: "trabajos de análisis de cada foto",
    desde: 'public."PhotoAnalysisJob"',
    columnas: [
      id,
      col("foto_id", '"photoId"', "número de foto"),
      col("estado", '"status"', "PENDING, PROCESSING, DONE o ERROR"),
      col("intentos", '"attempts"', "intentos"),
      creado(),
      fecha("actualizado_ar", '"updatedAt"', "último cambio"),
    ],
  },
];

function sqlDeVista(v: Vista): string {
  const columnas = v.columnas.map((c) => `  ${c.expr} AS ${c.nombre}`).join(",\n");
  return [
    `DROP VIEW IF EXISTS ${ESQUEMA}.${v.nombre};`,
    `CREATE VIEW ${ESQUEMA}.${v.nombre} ${/\bWHERE\b/.test(v.desde) ? "WITH (security_barrier) " : ""}AS`,
    `SELECT\n${columnas}\nFROM ${v.desde};`,
  ].join("\n");
}

/** Se puede volver a ejecutar. Necesita que el rol ya exista: si no, no se aplica nada. */
export function generarSqlVistas(): string {
  return [
    "BEGIN;",
    `CREATE SCHEMA IF NOT EXISTS ${ESQUEMA};`,
    ...VISTAS.map(sqlDeVista),
    [
      // Si una vista sale de la lista, el rol deja de poder leerla.
      `REVOKE ALL ON ALL TABLES IN SCHEMA ${ESQUEMA} FROM ${ROL};`,
      `GRANT USAGE ON SCHEMA ${ESQUEMA} TO ${ROL};`,
      ...VISTAS.map((v) => `GRANT SELECT ON ${ESQUEMA}.${v.nombre} TO ${ROL};`),
    ].join("\n"),
    "COMMIT;",
  ].join("\n\n");
}
