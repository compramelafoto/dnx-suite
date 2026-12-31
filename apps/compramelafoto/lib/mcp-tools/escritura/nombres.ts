/** Nombres de las herramientas de la etapa 2 (sin dependencias, para poder probarlos solos). */

/** En este orden se ofrecen en el conector. */
export const NOMBRES_CONECTOR = [
  "guia_para_crear_album",
  "crear_album",
  "actualizar_album",
  "extender_vencimiento",
  "regalo_por_impresa",
  "configurar_venta_por_reconocimiento",
  "crear_pack_digital",
  "editar_pack",
  "ver_progreso_escolar",
  "crear_escuela",
  "cargar_cursos",
  "vincular_album_a_escuela",
  "elegir_identificacion_alumnos",
  "configurar_comision_escuela",
  "preparar_recordatorio",
  "guia_para_armar_perfil",
  "ver_mi_perfil",
  "estado_mercado_pago",
  "actualizar_perfil",
  "actualizar_precios_por_defecto",
  "buscar_pedidos",
  "ver_pedido",
  "buscar_foto",
  "cambiar_venta_de_foto",
  "ver_tutoriales",
  "pedir_ayuda_al_soporte",
  "interesados_del_album",
  "preparar_aviso_a_interesados",
] as const;

/** No se pueden deshacer. */
export const NOMBRES_NO_REVERSIBLES: ReadonlySet<string> = new Set(["extender_vencimiento"]);

/**
 * Cambian o pisan datos que ya existen: llevan destructiveHint (lo pide la política del
 * directorio de Claude). Las demás de escritura sólo agregan algo nuevo (álbum, pack,
 * escuela, cursos o un borrador) y van con destructiveHint: false.
 */
export const NOMBRES_QUE_MODIFICAN: ReadonlySet<string> = new Set([
  "actualizar_album",
  "extender_vencimiento",
  "regalo_por_impresa",
  "configurar_venta_por_reconocimiento",
  "editar_pack",
  "vincular_album_a_escuela",
  "elegir_identificacion_alumnos",
  "configurar_comision_escuela",
  "actualizar_perfil",
  "actualizar_precios_por_defecto",
  "cambiar_venta_de_foto",
]);

/** Herramientas del bot que mandan mensajes o correos a terceros: nunca en el conector. */
export const NOMBRES_EXCLUIDOS = ["invitar_admin_escuela", "avisar_familias_fotos_listas", "reenviar_link_de_descarga"] as const;

/** Título que ve el fotógrafo en Claude para cada herramienta. */
export const TITULOS: Record<(typeof NOMBRES_CONECTOR)[number], string> = {
  guia_para_crear_album: "Guía para crear un álbum y venderlo",
  crear_album: "Crear un álbum",
  actualizar_album: "Cambiar datos y precios de un álbum",
  extender_vencimiento: "Extender el vencimiento",
  regalo_por_impresa: "Promo: regalo por impresa",
  configurar_venta_por_reconocimiento: "Vender «todas mis fotos» con selfie",
  crear_pack_digital: "Crear un pack de fotos digitales",
  editar_pack: "Cambiar un pack",
  ver_progreso_escolar: "Progreso del armado escolar",
  crear_escuela: "Crear una escuela",
  cargar_cursos: "Cargar cursos de una escuela",
  vincular_album_a_escuela: "Vincular un álbum a una escuela",
  elegir_identificacion_alumnos: "Cómo se identifica a los alumnos",
  configurar_comision_escuela: "Comisión de la escuela",
  preparar_recordatorio: "Preparar un recordatorio (lo enviás vos)",
  guia_para_armar_perfil: "Guía para armar tu perfil",
  ver_mi_perfil: "Mi perfil y qué me falta",
  estado_mercado_pago: "Estado de Mercado Pago",
  actualizar_perfil: "Cambiar datos de mi perfil",
  actualizar_precios_por_defecto: "Precios por defecto de álbumes nuevos",
  buscar_pedidos: "Buscar pedidos",
  ver_pedido: "Ver un pedido",
  buscar_foto: "Buscar una foto por su archivo",
  cambiar_venta_de_foto: "Vender o no una foto puntual",
  ver_tutoriales: "Tutoriales en video",
  pedir_ayuda_al_soporte: "Pedir ayuda al soporte",
  interesados_del_album: "Interesados de un álbum",
  preparar_aviso_a_interesados: "Preparar un aviso para los interesados",
};
