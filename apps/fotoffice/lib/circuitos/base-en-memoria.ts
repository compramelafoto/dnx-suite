/**
 * Base en memoria SÓLO PARA PRUEBAS del motor de etapas. Aplica de verdad los filtros que usa
 * el motor (igualdad —fechas por valor—, `in`, relaciones `circuit`/`stage`/`journey`),
 * `select`, `orderBy`, el índice único parcial de recorridos abiertos y deshace todo lo escrito
 * cuando la transacción lanza. Así las pruebas miran el resultado, no la forma de las llamadas.
 *
 * Como Prisma, `$transaction(fn)` le pasa a `fn` un cliente `tx` propio. Mientras la transacción
 * está abierta, usar el `prisma` global lanza (en la base real esa escritura quedaría afuera de
 * la transacción y no se desharía), y usar `tx` después de cerrada también lanza.
 * Para simular fallas o carreras, las pruebas reemplazan métodos en `tablas` (lo usan ambos).
 */

type Fila = Record<string, unknown>;
type Where = Record<string, unknown>;
type Orden = Record<string, "asc" | "desc">;

const TABLAS = [
  // Pedidos de impresión (el candado del saldo los consulta desde el motor de recorridos).
  "fotofficePrintOrder", "fotofficePrintOrderItem", "fotofficeArchivoTrabajo",
  "fotofficeCircuit", "fotofficeStage", "fotofficeStageTaskTemplate", "fotofficeLossReason",
  "fotofficeJourney", "fotofficeJourneyStep", "fotofficeTask", "serviceSalesLead", "workspaceMembership",
  "fotofficeStageRule", "fotofficeProcessedEvent", "fotofficeWorkspaceBranding", "serviceLeadForm",
  // Campos personalizados (0.5) y los registros a los que se cuelgan.
  "fotofficeCustomField", "fotofficeCustomFieldOption", "fotofficeCustomValue", "fotofficeCustomValueChange",
  "client", "member",
  // Numeración (0.5).
  "fotofficeSequence", "fotofficeSequenceChange", "fotofficeRecordNumber",
  // Plantillas de mensajes (0.6).
  "fotofficeMessageTemplate", "fotofficeMessage",
  // Contactos y consultas (etapa 1).
  "clientAudit", "fotofficeContactoPerfil", "fotofficeConsulta", "fotofficeConsultaCategoria", "fotofficeOrigen",
  "fotofficeRolParticipante", "fotofficeConsultaParticipante", "fotofficeConsultaAjustes",
  // Usuarios del equipo (el aviso de consulta nueva lee su correo).
  "user",
  // Registro de correos enviados (el aviso de un pago de Mercado Pago sin pedido se deduplica ahí).
  "sentEmailLog",
  // Bitácora de las listas (la importación de consultas deja su registro).
  "fotofficeListActivity",
  // Catálogo de Ventas y su ampliación para presupuestos (etapa 2).
  "product", "productCategory", "fotofficeProductoCatalogo", "fotofficeComboItem", "fotofficeCostoPlantilla", "fotofficeProveedor",
  // Recetas de insumos (stock de insumos, etapa 1): lo que gasta cada producto al tomarse un pedido.
  "fotofficeRecetaInsumo",
  // Embalaje por entrega (stock, etapa 1 de embalaje): envoltorios y forma de entrega de cada producto.
  "fotofficeEmbalaje", "fotofficeProductoEntrega", "fotofficeInsumo",
  // Presupuestos (etapa 2).
  "fotofficePresupuesto", "fotofficePresupuestoVersion", "fotofficePresupuestoVista", "fotofficePresupuestoAjustes",
  // Propuesta modelo por categoría (etapa 2, Entrega B).
  "fotofficePropuestaModelo", "fotofficePropuestaBorradorAuto",
  // Rubros de dos niveles (etapa 3): categorías de Caja y su perfil.
  "cashCategory", "fotofficeRubro",
  // Pedidos y cobros (etapa 3).
  "fotofficePedido", "fotofficePedidoCuota", "fotofficeCobro", "fotofficeCobroImputacion",
  // Cuentas a pagar, recordatorios de cuotas, ajustes de pedidos y checklist (etapa 3, Entrega B1).
  "fotofficeCuentaPagar", "fotofficeCuotaRecordatorio", "fotofficePedidoAjustes", "fotofficePedidoTarea",
  // El espacio (el agente de Saludos firma con su nombre si no tiene nombre comercial).
  "workspace",
  // Proyectos (etapa 4, Entrega A).
  "fotofficeProyecto", "fotofficeProductoProyecto", "fotofficeProyectoRol", "fotofficeProyectoParticipante",
  "fotofficeProyectoNota", "fotofficeProyectoAdjunto", "fotofficeProyectoEtapaPlan",
  // Agenda (etapa 4, Entrega B).
  "fotofficeCitaTipo", "fotofficeCita", "fotofficeCitaParticipante", "fotofficeProductoCita", "fotofficeAgendaAjustes",
  "fotofficeCitaRecordatorio",
  // Turnos de servicio (etapa 1).
  "fotofficeCitaTipoFranja", "fotofficeTurnosAjustes", "fotofficeTurno",
  // Contratos (etapa 5).
  "fotofficeContratoPlantilla", "fotofficePedidoContratante", "fotofficeContrato", "fotofficeContratoVersion",
  "fotofficeContratoFirmante", "fotofficeContratoEvento", "fotofficeContratoAjustes",
  // Galería (etapa 7).
  "fotofficeGaleria", "fotofficeGaleriaFoto", "fotofficeGaleriaCliente", "fotofficeGaleriaSeleccion", "fotofficeGaleriaComentario", "fotofficeGaleriaEvento",
  "fotofficeGaleriaAjustes", "fotofficeGaleriaCompra", "fotofficeGaleriaCompraFoto", "fotofficeGaleriaDescarga",
  "fotofficeGaleriaRonda", "fotofficeGaleriaDecision", "fotofficeGaleriaSeccion", "fotofficeGaleriaVideoYoutube",
  // Conexión con CLF (etapa 1): el álbum vinculado a un pedido o proyecto.
  "fotofficeClfVinculo",
  // Caja (los cobros de pedidos depositan y se anulan con contramovimiento), módulos encendidos y adjuntos.
  "cashAccount", "cashShift", "cashMovement", "workspaceFeatureModule", "fotofficeAttachment",
  // Perfil de precios del workspace y el personal del socio (portal).
  "fotofficePerfilPrecios", "fotofficePerfilPreciosSocio",
  // Etapa B: ajustes de cobro y transferencias esperadas.
  "fotofficeCobroAjustes", "fotofficeEsperaPago",
  // Impresión (etapa 1).
  "fotofficeTamanoImpresion", "fotofficeSalidaImpresion", "fotofficeSalidaTamano", "fotofficeProductoProduccion",
  "fotofficePreparacionImpresion", "fotofficeOriginalImpresion", "fotofficePiezaImpresion", "fotofficeHojaImpresion",
  "fotofficeRegistroImpresion", "saleItem", "fotofficePrintSettings",
  // Migración de Alboom (8B-2): el mapa de ids (lo histórico que no avisa), su libro de finanzas y la ficha.
  "fotofficeAlboomMapa", "fotofficeAlboomFinanza", "fotofficeNote", "fotofficeNoteCategory", "fotofficePersonEvent",
  // Bandeja de WhatsApp.
  "fotofficeWaConexion", "fotofficeWaChat", "fotofficeWaMensaje", "fotofficeWaRespuestaRapida", "fotofficeWaTelegramAviso", "fotofficeMetaAnuncio",
  // Stock (la seña de un pedido aparta unidades con `applyStockMovement`).
  "productVariant", "stockMovement",
  // Agente de Stock y compras: lo que el equipo anota que falta, el conteo de los lunes y las compras.
  "fotofficeFaltante", "fotofficeConteoStock", "fotofficeConteoStockRenglon", "fotofficePropuestaCompra", "fotofficePropuestaCompraRenglon",
  // Digitalización: entregas de videos y cargos extra (spec 2026-10-22, E6).
  "digitalizacionEntrega", "digitalizacionGrabacion", "digitalizacionCargo", "digitalizacionAjustes",
  // Comisión de plataforma (F1): el libro, la tasa por módulo y la marca de los cobros de digitalización.
  "workspaceFeeLedgerEntry", "workspaceModuleFee", "digitalizacionComision",
  // Presupuesto automático con aprobación por Telegram (2026-10-25).
  "fotofficeTelegramConexion", "fotofficePresupuestoAutoCategoria", "fotofficePresupuestoAutoAjustes", "fotofficePresupuestoAprobacion",
  "workspaceIntegration",
  // Testimonios del sitio (PR 3): el formulario público y la invitación personal.
  "fotofficeTestimonio", "fotofficeTestimonioInvitacion", "fotofficeTestimonioAjustes",
  // Equipo de agentes (2026-11-07): el canal en SystemSettings, la cola, el portfolio y el blog que toca el Periodista.
  "systemSettings", "fotofficeAgentePropuesta", "fotofficeTrabajo", "fotofficeTrabajoCategoria", "blogCategory", "blogPost",
  // Contactos DNX y agente Buscador (2026-11-08), y las etiquetas que se cuelgan a los contactos.
  "dnxContacto", "dnxContactoDato", "dnxContactoEvento", "dnxBuscadorTarea", "dnxBuscadorRegion",
  "fotofficeTag", "fotofficeTagAssignment",
  // Agente Vendedor (2026-11-09).
  "dnxVendedorModelo", "dnxVendedorHilo", "dnxVendedorCorreo", "dnxVendedorGasto", "dnxVendedorBaja",
  // Cuentas corrientes del equipo: el pago automático por efectivo cobrado en un punto.
  "fotofficeRepartoPunto", "fotofficeCuenta", "fotofficeCuentaMovimiento",
  // «Mi día» (etapa 1): ajustes, roles del equipo, tareas fijas y el punto de recepción del pedido.
  "fotofficeMiDiaAjustes", "fotofficeRolEquipo", "fotofficeTareaFija", "fotofficePuntoRecepcion",
  // Lo que además lee la pantalla: cómo saludar a la persona y si conectó su Telegram.
  "fotofficeEquipoFicha", "fotofficeTelegramPersona",
  // «Mi día» (etapa 3): agentes con persona responsable.
  "fotofficeAgenteResponsable", "fotofficeAgenteMensaje", "fotofficeSaludo",
  // Agente de Cobranzas.
  "fotofficeCobranza",
  // Agente de Seguimiento de consultas.
  "fotofficeSeguimiento",
  // Tarjetas souvenir automáticas.
  "fotofficeTarjetasAjustes", "fotofficeTarjetasArmado", "fotofficeCuestionarioEnvio",
  // Vigía y propuestas para aprobar.
  "fotofficeVigiaAjustes", "fotofficeVigiaAviso", "fotofficePropuesta",
  // Conexión del conector con Claude.
  "mcpOAuthClient", "mcpOAuthCode", "mcpOAuthToken",
  "fotofficeConectorAjustes", "fotofficeConectorPersona", "fotofficeConectorConexion", "fotofficeConectorRegistro",
  // Coberturas de una institución (el conector busca, muestra e invita).
  "coverage", "coverageRole", "coverageAssignment", "coverageApplication", "coverageCall", "coverageEvent", "coverageCollaboratorProfile",
  // Caja y facturación (el conector): pases, conteos de billetes, comprobantes, perfil fiscal, ventas y el tope del monotributo.
  "cashTransfer", "cashCount", "fotofficeInvoice", "fotofficeFiscalProfile", "fotofficeArcaCredential", "sale", "fotofficeInformesAjustes",
  // Sitio web desde el conector: blog, portfolio y visitas.
  "blogTag", "blogPostTag", "blogAuthor", "fotofficeTrabajoFoto", "fotofficeSitioVisita", "fotofficeWorkspaceWebsite",
  // Correo a socios: campañas libres, sus envíos y las bajas (el conector las prepara y las manda).
  "fotofficeMailingMessage", "fotofficeMailingSettings", "fotofficeEmailCampaign", "fotofficeEmailDelivery", "fotofficeEmailOptOut",
  "fotofficeWorkspaceDomain", "memberCategory",
  // Equipo, digitalización y cursos (el conector): comisiones de venta, descargas de videos y cursos con sus inscriptos.
  "fotofficeComisionVendedor", "fotofficeComisionProducto", "digitalizacionDescarga", "course", "courseInstance", "courseEnrollment",
] as const;
export type Tabla = (typeof TABLAS)[number];

/** Relación → (columna con el id, tabla de destino). */
const RELACIONES: Record<string, { columna: string; tabla: Tabla }> = {
  circuit: { columna: "circuitId", tabla: "fotofficeCircuit" },
  stage: { columna: "stageId", tabla: "fotofficeStage" },
  journey: { columna: "journeyId", tabla: "fotofficeJourney" },
  field: { columna: "fieldId", tabla: "fotofficeCustomField" },
  // Digitalización: la grabación es de un trabajo y el cargo, de una entrega.
  proyecto: { columna: "proyectoId", tabla: "fotofficeProyecto" },
  entrega: { columna: "entregaId", tabla: "digitalizacionEntrega" },
  // El ítem de un pedido de impresión (otras tablas tienen una columna `order` numérica: ver `cumple`).
  order: { columna: "orderId", tabla: "fotofficePrintOrder" },
  coverage: { columna: "coverageId", tabla: "coverage" },
  // El renglón de una propuesta de compra (en `dnxVendedorHilo`, `propuesta` es una columna Json).
  propuesta: { columna: "propuestaId", tabla: "fotofficePropuestaCompra" },
  call: { columna: "callId", tabla: "coverageCall" },
  coverageProfile: { columna: "coverageProfileId", tabla: "coverageCollaboratorProfile" },
};

const DEFECTOS: Partial<Record<Tabla, () => Fila>> = {
  fotofficeConteoStock: () => ({ estado: "PENDIENTE", hechoPorUserId: null, hechoEn: null, recordadoEn: null, pasadoADanielEn: null }),
  fotofficeConteoStockRenglon: () => ({ contado: null, detalle: null, movimientoId: null, diferenciaGrande: false, deshecho: false }),
  fotofficePropuestaCompra: () => ({ recordadaDanielEn: null }),
  fotofficePropuestaCompraRenglon: () => ({
    unidadCompra: null, proveedorId: null, porque: "", origen: "AGENTE", estado: "PROPUESTO", pedidoEn: null, recibidoEn: null, recordadoEn: null, avisoDanielEn: null,
  }),
  dnxContacto: () => ({
    nichos: [], plataformas: [], ciudad: null, provincia: null, region: null, lat: null, lng: null, web: null,
    instagram: null, facebook: null, email: null, telefono: null, whatsapp: null, googlePlaceId: null,
    estado: "NUEVO", vinculo: null, vinculoId: null, compradorClf: false, creadoEn: new Date(),
    actualizadoEn: new Date(), fusionadoEnId: null, claveDominio: null, claveInstagram: null, claveEmail: null,
    claveTelefono: null, claveNombreCiudad: null,
  }),
  fotofficeTag: () => ({ color: "gris", createdAt: new Date() }),
  fotofficeTagAssignment: () => ({ clientId: null, memberId: null, createdByUserId: null, createdAt: new Date() }),
  dnxContactoDato: () => ({ fuenteUrl: null, vistoEn: new Date() }),
  dnxContactoEvento: () => ({ datos: null, creadoEn: new Date() }),
  dnxBuscadorTarea: () => ({
    ciudad: null, nicho: null, paginas: 1, estado: "PENDIENTE", intentos: 0, resultado: null,
    costoGoogleUsdMicros: 0, costoClaudeUsdMicros: 0, tomadaEn: null, hechaEn: null,
  }),
  dnxBuscadorRegion: () => ({ estado: "EN_ESPERA", iniciadaEn: null, completadaEn: null, resumenEnviadoEn: null }),
  dnxVendedorModelo: () => ({
    estado: "PROPUESTO", contactoEjemploId: null, telegramMessageId: null, correcciones: 0, aprobadoPor: null,
    aprobadoEn: null, reemplazadoEn: null, creadoEn: new Date(), actualizadoEn: new Date(),
  }),
  dnxVendedorHilo: () => ({
    modeloId: null, estado: "PENDIENTE_ENVIO", cierre: null, borrador: null, propuesta: null, telegramMessageId: null,
    correcciones: 0, intentos: 0, respuestasAutomaticas: 0, modoManual: false, recordatorioCancelado: false,
    avisoInteresadoEn: null, tomadoEn: null, enviadoEn: null, recordadoEn: null, ultimaRespuestaEn: null,
    registradoEn: null, viaRegistro: null, usuarioClfId: null, rolClf: null, creadoEn: new Date(),
    actualizadoEn: new Date(),
  }),
  dnxVendedorCorreo: () => ({
    hiloId: null, contactoId: null, paso: null, resendId: null, messageId: null, clase: null, eventoId: null,
    tomadoEn: null, procesadoEn: null, entregadoEn: null, abiertoEn: null, clicEn: null, reboteEn: null,
    quejaEn: null, creadoEn: new Date(),
  }),
  dnxVendedorGasto: () => ({ hiloId: null, modeloId: null, creadoEn: new Date() }),
  dnxVendedorBaja: () => ({ creadoEn: new Date() }),
  fotofficeAgentePropuesta: () => ({
    estado: "PREPARANDO", fuenteUrl: null, blogPostId: null, telegramMessageId: null, correcciones: 0, datos: null,
    creadaEn: new Date(), resueltaEn: null,
  }),
  fotofficeCircuit: () => ({ isActive: true, isDefault: false, systemKey: null, createdAt: new Date() }),
  fotofficeStage: () => ({ color: "gris", days: 0, requireTasks: false, leadStatus: null, archivedAt: null }),
  fotofficeStageTaskTemplate: () => ({
    days: 0, required: false, ancla: "ETAPA", hecho: null, rol: null, rolUserId: null, rolParticipanteId: null, claveCompartida: null,
  }),
  fotofficeLossReason: () => ({ order: 0, isActive: true }),
  fotofficeMiDiaAjustes: () => ({ encendido: false, encendidoDesde: null, respaldoUserId: null, agentesEncendido: false, updatedAt: new Date() }),
  fotofficeAgenteResponsable: () => ({ userId: null, plazoHoras: null, updatedAt: new Date() }),
  fotofficeAgenteMensaje: () => ({ creadoEn: new Date() }),
  fotofficeSaludo: () => ({
    estado: "PENDIENTE", correcciones: 0, correccionesPedidas: [], creadoEn: new Date(), resueltoEn: null, resueltoPor: null,
  }),
  fotofficeCobranza: () => ({
    via: null, texto: "", estado: "PENDIENTE", error: null, correcciones: 0, correccionesPedidas: [], creadaEn: new Date(),
    resueltaEn: null, resueltaPor: null, avisoDaniel: null,
  }),
  fotofficeSeguimiento: () => ({
    via: null, texto: "", estado: "PENDIENTE", error: null, correcciones: 0, correccionesPedidas: [], creadaEn: new Date(),
    resueltaEn: null, resueltaPor: null,
  }),
  fotofficeTarjetasAjustes: () => ({ encendido: false, circuitId: null, aprobadores: [], proveedorId: null, updatedAt: new Date() }),
  fotofficeTarjetasArmado: () => ({
    nombre: null, cantidad: 60, estado: "PARA_APROBAR", version: 0, aprobadoPorUserId: null, aprobadoAt: null, enviadoAt: null,
    createdAt: new Date(), updatedAt: new Date(),
  }),
  fotofficeCuestionarioEnvio: () => ({ estado: "PENDIENTE", respuestas: null, createdAt: new Date(), respondidoEn: null }),
  fotofficeVigiaAjustes: () => ({ encendido: false, encendidoDesde: null, cuentasPropias: [], updatedAt: new Date() }),
  fotofficeVigiaAviso: () => ({ clasificacion: null, avisadoUserId: null, enviadoEn: null, intentos: 0, createdAt: new Date() }),
  fotofficeConectorAjustes: () => ({ encendido: false, updatedAt: new Date() }),
  fotofficeConectorPersona: () => ({ habilitada: false, updatedAt: new Date() }),
  fotofficeConectorConexion: () => ({ createdAt: new Date() }),
  fotofficeConectorRegistro: () => ({ createdAt: new Date() }),
  mcpOAuthClient: () => ({ createdAt: new Date() }),
  mcpOAuthCode: () => ({ usedAt: null }),
  mcpOAuthToken: () => ({ revokedAt: null, lastUsedAt: null, createdAt: new Date() }),
  fotofficePropuesta: () => ({
    chatId: null, texto: null, datos: null, estado: "PENDIENTE", pedidaPorUserId: null, aprobadaPorUserId: null, esperaDesde: null,
    resultado: null, telegramChatId: null, telegramMessageId: null, createdAt: new Date(), resueltaEn: null,
  }),
  fotofficeRolEquipo: () => ({ updatedAt: new Date() }),
  coverage: () => ({ status: "PLANIFICADA", addressLine: null, city: null, instructions: null, coordinatorUserId: null }),
  coverageRole: () => ({ vacancies: 1, startsAt: null, endsAt: null, createdAt: new Date() }),
  coverageAssignment: () => ({ respondBy: null, criteria: null, createdAt: new Date() }),
  fotofficeTareaFija: () => ({ rol: null, rolUserId: null, activa: true, createdAt: new Date(), updatedAt: new Date() }),
  fotofficePuntoRecepcion: () => ({ responsableUserId: null, activo: true, createdAt: new Date(), updatedAt: new Date() }),
  fotofficeJourney: () => ({
    stageId: null, outcome: null, lossReasonId: null, enteredStageAt: new Date(), stageDueAt: null,
    ownerUserId: null, closedAt: null, createdAt: new Date(),
  }),
  fotofficeJourneyStep: () => ({
    fromStageId: null, toStageId: null, outcome: null, note: null, auto: false, event: null,
    forcedWithPendingTasks: false, actorUserId: null, createdAt: new Date(),
  }),
  fotofficeTask: () => ({
    journeyId: null, stageId: null, dueAt: null, assigneeUserId: null, required: false, doneAt: null,
    doneByUserId: null, createdByUserId: null, createdAt: new Date(),
    templateId: null, origenKey: null, rol: null, noAplicaAt: null, noAplicaByUserId: null,
  }),
  serviceSalesLead: () => ({ status: "NEW", eventDate: null, createdAt: new Date(), updatedAt: new Date() }),
  fotofficeCustomField: () => ({ required: false, showInList: false, order: 0, archivedAt: null, createdAt: new Date() }),
  fotofficeCustomFieldOption: () => ({ order: 0, archivedAt: null }),
  fotofficeCustomValue: () => ({
    valueText: null, valueNumber: null, valueDate: null, valueBool: null, optionId: null, updatedAt: new Date(),
    updatedByUserId: null,
  }),
  fotofficeCustomValueChange: () => ({ before: null, after: null, actorUserId: null, actorLabel: null, createdAt: new Date() }),
  fotofficeSequence: () => ({ prefix: "", withYear: false, digits: 1, nextValue: 1, currentYear: null }),
  fotofficeSequenceChange: () => ({ before: null, after: null, actorUserId: null, actorLabel: null, createdAt: new Date() }),
  fotofficeRecordNumber: () => ({ year: null, createdAt: new Date() }),
  fotofficeMessageTemplate: () => ({
    subject: null, systemKey: null, enabled: false, order: 0, archivedAt: null, createdAt: new Date(), updatedAt: new Date(),
    updatedByUserId: null,
  }),
  fotofficeMessage: () => ({
    templateId: null, subject: null, automatic: false, providerId: null, errorCode: null, actorUserId: null, actorLabel: null,
    createdAt: new Date(),
  }),
  clientAudit: () => ({ actorUserId: null, changesJson: null, createdAt: new Date() }),
  fotofficeContactoPerfil: () => ({
    category: "CLIENTE", mobile: null, email2: null, birthday: null, website: null, province: null, country: null,
    postalCode: null, about: null, updatedAt: new Date(),
  }),
  fotofficeConsulta: () => ({
    originId: null, referrerClientId: null, estimatedValue: null, expectedCloseDate: null, eventStartsAt: null,
    eventTimeKnown: false, venue: null, ceremonyVenue: null, receptionVenue: null, city: null, guests: null,
    partnerOneName: null, partnerTwoName: null, vendedoraUserId: null, createdAt: new Date(), updatedAt: new Date(),
  }),
  fotofficeConsultaCategoria: () => ({ order: 0, archivedAt: null, legacyEventType: null, createdAt: new Date() }),
  fotofficeOrigen: () => ({ order: 0, archivedAt: null, createdAt: new Date() }),
  fotofficeRolParticipante: () => ({ order: 0, archivedAt: null, createdAt: new Date() }),
  fotofficeConsultaParticipante: () => ({ note: null, createdAt: new Date() }),
  fotofficeConsultaAjustes: () => ({ defaultOwnerUserId: null, notifyEmail: true, createTask: true, eventsPerDay: 1, updatedAt: new Date() }),
  product: () => ({ kind: "PRODUCTO", categoryId: null, isActive: true, costArs: null, createdAt: new Date(), updatedAt: new Date() }),
  fotofficeFaltante: () => ({ productId: null, texto: null, comentario: null, creadoPorUserId: null, creadoEn: new Date() }),
  productCategory: () => ({ order: 0, isActive: true, createdAt: new Date(), updatedAt: new Date() }),
  fotofficeProductoCatalogo: () => ({
    inPriceList: false, incomeLabel: null, incomeCategoryId: null, isCombo: false, createdAt: new Date(), updatedAt: new Date(),
  }),
  fotofficeComboItem: () => ({ quantity: 1, order: 0, createdAt: new Date() }),
  fotofficeRecetaInsumo: () => ({ porCada: 1, order: 0, createdAt: new Date(), updatedAt: new Date() }),
  fotofficeEmbalaje: () => ({ piezasPorUnidad: null, orden: 0, activo: true, createdAt: new Date(), updatedAt: new Date() }),
  fotofficeProductoEntrega: () => ({ anchoCm: null, altoCm: null, embalajeSiguiente: false, embalajeFijoId: null, createdAt: new Date(), updatedAt: new Date() }),
  fotofficeCostoPlantilla: () => ({ supplierClientId: null, perUnit: false, daysFromEvent: 0, order: 0, createdAt: new Date(), updatedAt: new Date() }),
  fotofficePresupuesto: () => ({
    status: "BORRADOR", currentVersionId: null, acceptedVersionId: null, ownerUserId: null, validUntil: null,
    pedidoPorConfirmar: false, createdAt: new Date(), updatedAt: new Date(),
  }),
  fotofficePresupuestoVersion: () => ({
    terms: null, paymentProposal: null, paymentOptions: null, chosenPaymentOptionId: null, costSnapshot: null,
    createdByUserId: null, createdAt: new Date(), sentAt: null,
    tokenHash: null, tokenExpiresAt: null, revokedAt: null, acceptedAt: null, acceptedName: null, acceptedIpHash: null,
    acceptedUserAgent: null,
  }),
  fotofficePresupuestoVista: () => ({ viewedAt: new Date(), ipHash: null, userAgent: null }),
  fotofficePresupuestoAjustes: () => ({
    validityDays: 15, terms: null, paymentProposal: null, paymentOptions: null, followUpDays: 3, followUpEnabled: false,
    updatedAt: new Date(),
  }),
  fotofficePropuestaModelo: () => ({ terms: null, autoSendOnWeb: false, templateId: null, updatedAt: new Date(), updatedByUserId: null }),
  fotofficeTelegramConexion: () => ({
    chatId: null, chatNombre: null, linkCode: null, linkCodeExpiresAt: null, linkedAt: null, connectedByUserId: null, bandejaActiva: true,
    createdAt: new Date(), updatedAt: new Date(),
  }),
  fotofficePresupuestoAutoCategoria: () => ({ telegramEnabled: false, portfolio: null, updatedByUserId: null, createdAt: new Date(), updatedAt: new Date() }),
  fotofficePresupuestoAutoAjustes: () => ({ acuseEnabled: true, acuseText: null, updatedByUserId: null, createdAt: new Date(), updatedAt: new Date() }),
  fotofficePresupuestoAprobacion: () => ({
    presupuestoId: null, categoryId: null, waId: null, telegramChatId: null, telegramMessageId: null, channels: null, errorCode: null,
    approvedVia: null, approvedByUserId: null, approvedAt: null, sentAt: null, createdAt: new Date(), updatedAt: new Date(),
  }),
  fotofficePropuestaBorradorAuto: () => ({ createdAt: new Date(), createdByUserId: null }),
  fotofficeWaConexion: () => ({
    phoneNumberId: null, wabaId: null, displayPhone: null, modo: "SIMULADO", pausaBotHoras: 4,
    igAccountId: null, igPageId: null, igUsuario: null, igActivo: false,
    createdAt: new Date(), updatedAt: new Date(),
  }),
  fotofficeWaChat: () => ({
    canal: "WHATSAPP", usuarioInstagram: null, nombre: null, clientId: null, estado: "BOT", asignadoUserId: null, botPausadoHasta: null, botExcluido: false, ultimoEntranteEn: null,
    ultimoMensajeTexto: null, ultimoMensajeTipo: null, noLeidos: 0, resueltoPorUserId: null, resumen: null, resumenEn: null, derivadoSinVerUserId: null, anuncioId: null,
    createdAt: new Date(), updatedAt: new Date(),
  }),
  fotofficeWaRespuestaRapida: () => ({ orden: 0, activa: true, createdAt: new Date(), updatedAt: new Date() }),
  fotofficeWaTelegramAviso: () => ({ textoPendiente: null, telegramPendienteId: null, pendienteEn: null, createdAt: new Date() }),
  fotofficeMetaAnuncio: () => ({
    titulo: null, adName: null, adsetName: null, campaignId: null, campaignName: null, consultadoEn: null, intentos: 0, error: null,
    createdAt: new Date(), updatedAt: new Date(),
  }),
  fotofficeWaMensaje: () => ({
    autorUserId: null, autorLabel: null, tipo: "TEXTO", texto: null, media: null, waMessageId: null,
    estadoEnvio: "RECIBIDO", errorCodigo: null, clientToken: null, createdAt: new Date(),
  }),
  cashCategory: () => ({ isActive: true, order: 0, createdAt: new Date(), updatedAt: new Date() }),
  fotofficeRubro: () => ({ parentCategoryId: null, code: null, createdAt: new Date(), updatedAt: new Date() }),
  fotofficePedido: () => ({
    presupuestoId: null, acceptedVersionId: null, consultaLeadId: null, status: "CONFIRMADO", cancelReason: null,
    paymentOption: null, eventDate: null, eventLabel: null, incomeCategoryId: null, ownerUserId: null, accessTokenHash: null,
    createdByUserId: null, altaKey: null, createdAt: new Date(), updatedAt: new Date(),
  }),
  fotofficePedidoCuota: () => ({ suggestedMethod: null, createdAt: new Date(), updatedAt: new Date() }),
  fotofficeCobro: () => ({
    feeArs: null, netArs: null, providerPaymentRef: null, cashMovementId: null, attachmentId: null, voidedAt: null,
    voidReason: null, voidCashMovementId: null, idempotencyKey: null, createdByUserId: null, createdAt: new Date(), updatedAt: new Date(),
  }),
  fotofficeCobroImputacion: () => ({ createdAt: new Date() }),
  fotofficeCuentaPagar: () => ({
    pedidoId: null, supplierClientId: null, costoPlantillaId: null, dueDate: null, costCategoryId: null, paidAt: null,
    paidMethod: null, paidCashMovementId: null, voidedAt: null, voidReason: null, voidCashMovementId: null,
    idempotencyKey: null, createdByUserId: null, createdAt: new Date(), updatedAt: new Date(),
  }),
  fotofficeCuotaRecordatorio: () => ({ sentAt: new Date(), kind: "ANTES" }),
  fotofficePedidoAjustes: () => ({
    reminderDays: 1, reminderEnabled: false, reminderAfterDays: null, incomeCategoryId: null, checklistTemplates: null, updatedAt: new Date(),
  }),
  fotofficePedidoTarea: () => ({ doneAt: null, doneByUserId: null, createdAt: new Date(), updatedAt: new Date() }),
  fotofficeProyecto: () => ({
    pedidoId: null, pedidoItemIndex: null, productId: null, eventDate: null, finalDueDate: null, ownerUserId: null,
    delegateUserId: null, description: null, suspendedAt: null, suspendReason: null, externalId: null,
    createdByUserId: null, createdAt: new Date(), updatedAt: new Date(),
  }),
  fotofficeProductoProyecto: () => ({
    ownerUserId: null, daysFromEvent: 0, nameTemplate: null, order: 0, createdAt: new Date(), updatedAt: new Date(),
  }),
  fotofficeProyectoRol: () => ({ order: 0, isActive: true, createdAt: new Date(), updatedAt: new Date() }),
  fotofficeProyectoParticipante: () => ({ userId: null, clientId: null, roleId: null, note: null, createdAt: new Date() }),
  fotofficeProyectoNota: () => ({ authorUserId: null, createdAt: new Date(), updatedAt: new Date() }),
  fotofficeProyectoAdjunto: () => ({
    status: "PENDIENTE", uploadedByUserId: null, deletedAt: null, purgeAfter: null, createdAt: new Date(),
  }),
  fotofficeCitaTipo: () => ({
    color: "#6b7280", order: 0, isActive: true, createdAt: new Date(), updatedAt: new Date(),
    isBookable: false, publicDescription: null, durationMinutes: null, modality: null, address: null, imageUrl: null, metaPixelId: null,
  }),
  fotofficeTurnosAjustes: () => ({
    pageTitle: null, pageIntro: null, cancelWindowHours: 48, bufferMinutes: 0, minAdvanceHours: 24, maxAdvanceDays: 60, notifyEmail: null, updatedAt: new Date(),
  }),
  fotofficeTurno: () => ({
    hostUserId: null, status: "CONFIRMADO", contactPhone: null, answers: null, citaId: null, clientId: null, cancelledAt: null,
    cancelledBy: null, cancelledInWindow: null, rejectReason: null, createdAt: new Date(), updatedAt: new Date(),
  }),
  fotofficeCita: () => ({
    status: "AGENDADA", allDay: false, typeId: null, location: null, notes: null, ownerUserId: null, clientId: null,
    proyectoId: null, pedidoId: null, consultaLeadId: null, reglaId: null, pedidoItemIndex: null, googleEventId: null,
    googleEtag: null, googleUpdatedAt: null, createdByUserId: null, createdAt: new Date(), updatedAt: new Date(),
  }),
  fotofficeCitaParticipante: () => ({ userId: null, clientId: null, roleId: null, note: null, createdAt: new Date() }),
  fotofficeProductoCita: () => ({
    typeId: null, title: null, daysFromEvent: 0, startTime: null, durationMinutes: 60, ownerUserId: null, order: 0,
    createdAt: new Date(), updatedAt: new Date(),
  }),
  fotofficeAgendaAjustes: () => ({
    googleCalendarId: null, googleSyncToken: null, googleLastSyncAt: null, defaultLayers: null, reminderEnabled: false,
    reminderHours: 24, updatedAt: new Date(),
  }),
  fotofficeCitaRecordatorio: () => ({ sentAt: new Date() }),
  fotofficeContratoPlantilla: () => ({ isActive: true, order: 0, createdAt: new Date(), updatedAt: new Date() }),
  fotofficePedidoContratante: () => ({ createdAt: new Date() }),
  fotofficeContrato: () => ({
    templateId: null, status: "BORRADOR", currentVersionId: null, sentAt: null, signedAt: null, rejectedAt: null,
    voidedAt: null, voidReason: null, pdfKey: null, pdfHash: null, pdfSentAt: null, manualSignedAt: null,
    manualAttachmentId: null, ownerUserId: null, createdByUserId: null, createdAt: new Date(), updatedAt: new Date(),
  }),
  fotofficeContratoVersion: () => ({ revokedAt: null }),
  fotofficeContratoFirmante: () => ({
    clientId: null, docNumber: null, viewedAt: null, codeHash: null, codeExpiresAt: null, codeAttempts: 0,
    codesSentInWindow: 0, codeWindowStart: null, verifiedAt: null, typedName: null, signatureKey: null, signedAt: null,
    ipHash: null, userAgent: null, rejectedAt: null, rejectReason: null, lastReminderAt: null,
  }),
  fotofficeContratoEvento: () => ({ firmanteId: null, actorUserId: null, data: null, createdAt: new Date() }),
  fotofficeContratoAjustes: () => ({
    companySignatureKey: null, companyName: null, companyTaxId: null, companyAddress: null, consentClause: null,
    reminderEnabled: false, reminderDays: 3, updatedAt: new Date(),
  }),
  fotofficeGaleria: () => ({
    message: null, saleMode: "SELECCION", kind: "SELECCION", selectionMode: "LIBRE", minSelect: null, maxSelect: null,
    allowComments: true, downloadMode: "VISTA", status: "BORRADOR", coverFotoId: null, orderMode: "NOMBRE", publishedAt: null,
    archivedAt: null, ownerUserId: null, createdByUserId: null, createdAt: new Date(), updatedAt: new Date(),
    includedCount: 0, pricingMode: null, unitPriceArs: null, packageSize: null, packagePriceArs: null, discountMode: "NINGUNO",
    discountPct: null, discountRules: null, incomeCategoryId: null,
    coverStyle: "TAPA", gridStyle: "JUSTIFICADA", coverFocusX: null, coverFocusY: null, coverUploadKey: null, musicKey: null,
  }),
  fotofficeGaleriaFoto: () => ({
    viewKey: null, thumbKey: null, status: "PENDIENTE", errorReason: null, sizeBytes: null, width: null, height: null, order: 0,
    attempts: 0, uploadedByUserId: null, rondaId: null, seccionId: null, createdAt: new Date(), updatedAt: new Date(),
  }),
  fotofficeGaleriaCliente: () => ({
    clientId: null, email: null, phone: null, revokedAt: null, status: "EN_PROGRESO", firstSeenAt: null, lastSeenAt: null,
    submittedAt: null, submitMessage: null, finalizedAt: null, reopenedAt: null, createdAt: new Date(), updatedAt: new Date(),
  }),
  fotofficeGaleriaSeleccion: () => ({ createdAt: new Date() }),
  fotofficeGaleriaComentario: () => ({ authorUserId: null, rondaId: null, pinX: null, pinY: null, pinNumber: null, createdAt: new Date() }),
  fotofficeGaleriaRonda: () => ({ status: "ABIERTA", note: null, createdByUserId: null, createdAt: new Date(), closedAt: null }),
  fotofficeGaleriaDecision: () => ({ message: null, createdAt: new Date() }),
  fotofficeGaleriaSeccion: () => ({ text: null, order: 0, createdAt: new Date(), updatedAt: new Date() }),
  fotofficeGaleriaVideoYoutube: () => ({ title: null, order: 0, createdAt: new Date(), updatedAt: new Date() }),
  fotofficeGaleriaEvento: () => ({ galeriaClienteId: null, actorUserId: null, data: null, createdAt: new Date() }),
  fotofficeGaleriaAjustes: () => ({
    defaultMessage: null, defaultSelectionMode: "LIBRE", defaultAllowComments: true, defaultDownloadMode: "VISTA", defaultIncomeCategoryId: null,
    defaultCoverStyle: "TAPA", defaultGridStyle: "JUSTIFICADA", updatedAt: new Date(),
  }),
  fotofficeGaleriaCompra: () => ({
    status: "PENDIENTE", discountArs: "0.00", mpPreferenceId: null, providerPaymentRef: null, paidAt: null, feeArs: null, netArs: null,
    cashMovementId: null, createdAt: new Date(), updatedAt: new Date(),
  }),
  fotofficeGaleriaCompraFoto: () => ({}),
  fotofficeGaleriaDescarga: () => ({
    galeriaClienteId: null, status: "PENDIENTE", parts: [], cursor: null, errorReason: null, requestedEmail: null, notifiedAt: null,
    createdAt: new Date(), updatedAt: new Date(),
  }),
  cashAccount: () => ({ kind: "EFECTIVO", isVault: false, isDefault: false, isActive: true, order: 0, fixedFloatArs: null }),
  cashShift: () => ({ status: "ABIERTO", openedAt: new Date(), closedAt: null }),
  cashMovement: () => ({
    shiftId: null, categoryId: null, paymentMethod: "EFECTIVO", clientId: null, receiptRef: null, sourceModule: "manual",
    sourceRef: null, reversesMovementId: null, reverseReason: null, transferId: null, createdByUserId: null, createdAt: new Date(),
  }),
  workspaceFeatureModule: () => ({ enabled: false, createdAt: new Date(), updatedAt: new Date() }),
  fotofficeAttachment: () => ({ clientId: null, memberId: null, status: "LISTO", deletedAt: null, origen: null, createdAt: new Date() }),
  fotofficeTamanoImpresion: () => ({ orden: 0, activo: true, createdAt: new Date(), updatedAt: new Date() }),
  fotofficeSalidaImpresion: () => ({
    proveedorId: null, ppp: 300, nitidez: "NORMAL", escalaXMil: 1000, escalaYMil: 1000, margenSinBordesMm: "0.0",
    admiteCopias: true, activo: true, createdAt: new Date(), updatedAt: new Date(),
  }),
  fotofficeProductoProduccion: () => ({ unidad: "HOJA", createdAt: new Date(), updatedAt: new Date() }),
  fotofficePreparacionImpresion: () => ({ destino: "LOCAL", productId: null, clientId: null, saleItemId: null, proyectoId: null, estado: "PREPARANDO", createdAt: new Date(), updatedAt: new Date() }),
  fotofficeOriginalImpresion: () => ({ previewKey: null, bytes: 0, anchoPx: 0, altoPx: 0, perfilColor: null, estado: "PENDIENTE", archivoTrabajoId: null, adjuntoId: null, adjuntoPropio: false, createdAt: new Date() }),
  fotofficePiezaImpresion: () => ({ medida: null, plazo: null, papel: null, tamanoId: null, anchoMm: null, altoMm: null, cantidad: 1, revisadaAt: null, createdAt: new Date(), updatedAt: new Date() }),
  fotofficeHojaImpresion: () => ({ finalKey: null, finalHuella: null, finalAnchoPx: 0, finalAltoPx: 0, copias: 1, createdAt: new Date(), updatedAt: new Date() }),
  fotofficeRegistroImpresion: () => ({ hojaId: null, productId: null, saleItemId: null, proyectoId: null, userId: null, createdAt: new Date() }),
  fotofficePerfilPrecios: () => ({ schemaVersion: 1, source: null, updatedAt: new Date(), updatedByUserId: null }),
  fotofficePerfilPreciosSocio: () => ({ schemaVersion: 1, createdAt: new Date(), updatedAt: new Date() }),
  fotofficeCobroAjustes: () => ({
    autoConfirmarPedido: false, alias: null, cbuCvu: null, titular: null, cuit: null, banco: null, montoUnico: false,
    updatedAt: new Date(), updatedByUserId: null,
  }),
  fotofficeEsperaPago: () => ({ importeUnicoArs: null, estado: "ESPERANDO", creadaEn: new Date(), conciliadaEn: null, cobroId: null, updatedAt: new Date() }),
  workspaceFeeLedgerEntry: () => ({ membershipPaymentId: null, bookingId: null, note: null, actorUserId: null, createdAt: new Date() }),
  digitalizacionComision: () => ({ createdAt: new Date() }),
  fotofficeTestimonio: () => ({
    extracto: null, autorDetalle: null, autorFotoUrl: null, autorFotoKey: null, autorEnlace: null, autorEmail: null, calificacion: null,
    estado: "PENDIENTE", consentimiento: false, consentimientoAt: null, consentimientoTexto: null, clientId: null, proyectoId: null,
    trabajoId: null, invitacionId: null, destacado: false, orden: 0, moderadoPorUserId: null, moderadoAt: null, origenExternoId: null,
    createdAt: new Date(), updatedAt: new Date(),
  }),
  fotofficeTestimonioInvitacion: () => ({
    clientId: null, proyectoId: null, correo: null, nombreSugerido: null, detalleSugerido: null, estado: "ENVIADA", canal: null,
    enviadaAt: new Date(), respondidaAt: null, claveIdempotencia: null, createdByUserId: null,
  }),
  fotofficeMailingMessage: () => ({
    imageUrl: null, ctaLabel: null, ctaUrl: null, categoryIds: [], specialties: [], status: "DRAFT", scheduledAt: null, createdByUserId: null,
    approvalRequestedAt: null, approvedByUserId: null, approvedAt: null, campaignId: null, sentAt: null, createdAt: new Date(), updatedAt: new Date(),
  }),
  fotofficeMailingSettings: () => ({ bulkEnabled: false, weeklyBlogDigest: false, requireApproval: false }),
  fotofficeEmailCampaign: () => ({
    status: "SENDING", recipientsTotal: 0, sentCount: 0, failedCount: 0, optedOutCount: 0, messageId: null, createdAt: new Date(), finishedAt: null,
  }),
  fotofficeEmailDelivery: () => ({
    memberId: null, firstName: null, status: "PENDING", claimedAt: null, resendId: null, error: null, sentAt: null, deliveredAt: null,
    openedAt: null, clickedAt: null, bouncedAt: null, complainedAt: null, createdAt: new Date(),
  }),
  memberCategory: () => ({ isActive: true, order: 0 }),
  fotofficeTestimonioAjustes: () => ({ automaticoEncendido: false, diasDespues: 7, encendidoAt: null, avisarAlEquipo: true, updatedAt: new Date() }),
};

function igual(a: unknown, b: unknown): boolean {
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  return a === b;
}

function clonar(v: unknown): unknown {
  if (v instanceof Date) return new Date(v.getTime());
  if (Array.isArray(v)) return v.map(clonar);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clonar(x)]));
  return v;
}

export function crearBaseEnMemoria() {
  const datos = Object.fromEntries(TABLAS.map((t) => [t, [] as Fila[]])) as Record<Tabla, Fila[]>;
  let secuencia = 0;
  const transacciones: { opciones: unknown }[] = [];

  function cumple(f: Fila, where: Where | undefined): boolean {
    if (!where) return true;
    return Object.entries(where).every(([k, cond]) => {
      if (cond === undefined) return true;
      if (k === "OR") return (cond as Where[]).some((w) => cumple(f, w));
      if (k === "AND") return (cond as Where[]).every((w) => cumple(f, w));
      // Como Prisma: NOT { a, b } = no (a y b); NOT [x, y] = no x y no y.
      if (k === "NOT") return (Array.isArray(cond) ? (cond as Where[]) : [cond as Where]).every((w) => !cumple(f, w));
      const rel = RELACIONES[k];
      // `order` sólo es relación en las filas con `orderId`; en las demás es la columna de orden.
      if (rel && cond && typeof cond === "object" && ((k !== "order" && k !== "propuesta") || rel.columna in f)) {
        const destino = datos[rel.tabla].find((x) => x.id === f[rel.columna]);
        return destino !== undefined && cumple(destino, cond as Where);
      }
      if (cond && typeof cond === "object" && !(cond instanceof Date)) {
        const c = cond as Record<string, unknown>;
        // Como Prisma en una columna Json: `{ path: ["a", "b"], equals: x }` compara el valor de adentro.
        if (Array.isArray(c.path)) {
          let adentro: unknown = f[k] ?? null;
          for (const p of c.path as string[]) adentro = adentro && typeof adentro === "object" ? ((adentro as Record<string, unknown>)[p] ?? null) : null;
          return igual(adentro, c.equals);
        }
        const v = f[k] ?? null;
        const n = (x: unknown) => (x instanceof Date ? x.getTime() : (x as number | string));
        return Object.entries(c).every(([op, x]) => {
          if (x === undefined) return true;
          if (op === "in") return (x as unknown[]).some((y) => igual(v, y));
          if (op === "notIn") return !(x as unknown[]).some((y) => igual(v, y));
          if (op === "not") return !igual(v, x);
          // `mode` sólo modifica a `contains` y `equals`.
          if (op === "mode") return true;
          if (v === null) return false;
          if (op === "equals") {
            if (c.mode !== "insensitive") return igual(v, x);
            return String(v).toLowerCase() === String(x).toLowerCase();
          }
          if (op === "startsWith") return String(v).startsWith(String(x));
          // Como Prisma en una columna de lista (`String[]`): `{ has: x }` = la lista contiene x.
          if (op === "has") return Array.isArray(v) && v.some((y) => igual(y, x));
          if (op === "hasSome") return Array.isArray(v) && (x as unknown[]).some((y) => v.some((w) => igual(w, y)));
          if (op === "contains") {
            const a = String(v), b = String(x);
            return c.mode === "insensitive" ? a.toLowerCase().includes(b.toLowerCase()) : a.includes(b);
          }
          if (op === "lt") return n(v) < n(x);
          if (op === "lte") return n(v) <= n(x);
          if (op === "gt") return n(v) > n(x);
          if (op === "gte") return n(v) >= n(x);
          throw new Error(`Filtro no soportado en ${k}: ${op}`);
        });
      }
      return igual(f[k] ?? null, cond);
    });
  }

  function elegir(f: Fila, select?: Record<string, boolean>): Fila {
    const copia = clonar(f) as Fila;
    if (!select) return copia;
    return Object.fromEntries(Object.keys(select).filter((k) => select[k]).map((k) => [k, copia[k]]));
  }

  function ordenar(filas: Fila[], orderBy?: Orden | Orden[]): Fila[] {
    if (!orderBy) return filas;
    const claves = (Array.isArray(orderBy) ? orderBy : [orderBy]).flatMap((o) => Object.entries(o));
    return [...filas].sort((a, b) => {
      for (const [k, dir] of claves) {
        const va = a[k] instanceof Date ? (a[k] as Date).getTime() : (a[k] as number | string);
        const vb = b[k] instanceof Date ? (b[k] as Date).getTime() : (b[k] as number | string);
        if (va < vb) return dir === "asc" ? -1 : 1;
        if (va > vb) return dir === "asc" ? 1 : -1;
      }
      return 0;
    });
  }

  /** Índices únicos que el motor usa para detectar carreras y repeticiones. */
  type Unico = { columnas: string[]; aplica?: (f: Fila) => boolean };
  const UNICOS: Partial<Record<Tabla, Unico[]>> = {
    fotofficeJourney: [{ columnas: ["workspaceId", "subjectType", "subjectId", "kind"], aplica: (f) => f.closedAt === null }],
    fotofficeProcessedEvent: [{ columnas: ["journeyId", "event", "sourceRef"] }],
    fotofficeTarjetasArmado: [{ columnas: ["proyectoId"] }],
    fotofficeVigiaAjustes: [{ columnas: ["workspaceId"] }],
    mcpOAuthCode: [{ columnas: ["codeHash"] }],
    fotofficeConectorAjustes: [{ columnas: ["workspaceId"] }],
    fotofficeConectorPersona: [{ columnas: ["workspaceId", "userId"] }],
    fotofficeConectorConexion: [{ columnas: ["clientId", "userId"] }],
    fotofficeVigiaAviso: [{ columnas: ["refId", "momento", "tipo"] }],
    // «Mi día»: único parcial (workspaceId, origenKey) donde origenKey no es null, como en la migración.
    fotofficeTask: [{ columnas: ["workspaceId", "origenKey"], aplica: (f) => f.origenKey !== null && f.origenKey !== undefined }],
    fotofficeMiDiaAjustes: [{ columnas: ["workspaceId"] }],
    // Agente de Stock y compras: un conteo por semana y un renglón por producto.
    fotofficeConteoStock: [{ columnas: ["workspaceId", "semana"] }],
    fotofficeConteoStockRenglon: [{ columnas: ["conteoId", "productId"] }],
    fotofficePropuestaCompra: [{ columnas: ["workspaceId", "semana", "urgente"] }],
    fotofficePropuestaCompraRenglon: [{ columnas: ["propuestaId", "productId"] }],
    fotofficeRolEquipo: [{ columnas: ["workspaceId", "rol"] }],
    coverageAssignment: [{ columnas: ["coverageId", "memberId"] }],
    fotofficeAgenteResponsable: [{ columnas: ["workspaceId", "agente"] }],
    fotofficeAgenteMensaje: [{ columnas: ["chatId", "messageId"] }],
    fotofficeSaludo: [{ columnas: ["workspaceId", "clientId", "fechaEvento", "anio"] }],
    fotofficeCobranza: [{ columnas: ["pedidoId", "vencimientoBase", "paso"] }],
    fotofficeSeguimiento: [{ columnas: ["versionId", "paso", "dia"] }],
    // Buscador: único con NULLS NOT DISTINCT (ciudad y nicho nulos cuentan como iguales; `igual` trata null === null).
    dnxBuscadorTarea: [{ columnas: ["region", "provincia", "ciudad", "tipo", "nicho", "fuente"] }],
    // Vendedor: un hilo por contacto, token y resendId únicos, y dos únicos parciales sobre el modelo de cada grupo.
    dnxVendedorHilo: [{ columnas: ["contactoId"] }, { columnas: ["token"] }],
    dnxVendedorCorreo: [{ columnas: ["resendId"], aplica: (f) => f.resendId !== null && f.resendId !== undefined }],
    dnxVendedorBaja: [{ columnas: ["email"] }],
    dnxVendedorModelo: [
      { columnas: ["grupo"], aplica: (f) => f.estado === "PROPUESTO" },
      { columnas: ["grupo"], aplica: (f) => f.estado === "APROBADO" && (f.reemplazadoEn === null || f.reemplazadoEn === undefined) },
    ],
    // Presupuesto automático: una aprobación por consulta y un ajuste por categoría.
    fotofficePresupuestoAprobacion: [{ columnas: ["workspaceId", "leadId"] }],
    fotofficePresupuestoAutoCategoria: [{ columnas: ["workspaceId", "categoryId"] }],
    fotofficeTelegramConexion: [{ columnas: ["workspaceId"] }],
    systemSettings: [{ columnas: ["key"] }],
    // Como en el schema (@@unique workspaceId+name) y la migración (único parcial donde systemKey no es null).
    fotofficeCircuit: [
      { columnas: ["workspaceId", "name"] },
      { columnas: ["workspaceId", "systemKey"], aplica: (f) => f.systemKey !== null && f.systemKey !== undefined },
    ],
    fotofficeCustomField: [{ columnas: ["workspaceId", "entityType", "key"] }],
    fotofficeCustomValue: [{ columnas: ["fieldId", "entityId"] }],
    fotofficeSequence: [{ columnas: ["workspaceId", "key"] }],
    // Como en la migración: uno común y dos parciales (con año / sin año).
    fotofficeRecordNumber: [
      { columnas: ["entityType", "entityId"] },
      { columnas: ["workspaceId", "sequenceKey", "year", "value"], aplica: (f) => f.year !== null && f.year !== undefined },
      { columnas: ["workspaceId", "sequenceKey", "value"], aplica: (f) => f.year === null || f.year === undefined },
    ],
    // Como en la migración: único parcial donde systemKey no es null.
    fotofficeMessageTemplate: [
      { columnas: ["workspaceId", "systemKey"], aplica: (f) => f.systemKey !== null && f.systemKey !== undefined },
    ],
    // Las pruebas viejas cargan clientes sin número: el único sólo aplica a los que lo tienen.
    client: [{ columnas: ["workspaceId", "clientNumber"], aplica: (f) => f.clientNumber !== null && f.clientNumber !== undefined }],
    // Etapa 1: los de la migración.
    fotofficeContactoPerfil: [{ columnas: ["clientId"] }],
    fotofficeConsulta: [{ columnas: ["leadId"] }],
    fotofficeConsultaCategoria: [{ columnas: ["workspaceId", "name"] }],
    fotofficeOrigen: [{ columnas: ["workspaceId", "name"] }],
    fotofficeRolParticipante: [{ columnas: ["workspaceId", "name"] }],
    fotofficeConsultaParticipante: [{ columnas: ["consultaId", "clientId", "roleId"] }],
    fotofficeConsultaAjustes: [{ columnas: ["workspaceId"] }],
    // Etapa 2: los de la migración (y el de categorías de Ventas, que ya existía).
    productCategory: [{ columnas: ["workspaceId", "name"] }],
    fotofficeProductoCatalogo: [{ columnas: ["productId"] }],
    fotofficeComboItem: [{ columnas: ["comboProductId", "componentProductId"] }],
    fotofficeRecetaInsumo: [{ columnas: ["productId", "insumoId"] }],
    fotofficeEmbalaje: [{ columnas: ["insumoId"] }],
    fotofficeProductoEntrega: [{ columnas: ["productId"] }],
    fotofficeInsumo: [{ columnas: ["productId"] }],
    fotofficePresupuesto: [
      { columnas: ["currentVersionId"], aplica: (f) => f.currentVersionId !== null && f.currentVersionId !== undefined },
      { columnas: ["acceptedVersionId"], aplica: (f) => f.acceptedVersionId !== null && f.acceptedVersionId !== undefined },
    ],
    fotofficePresupuestoVersion: [
      { columnas: ["presupuestoId", "number"] },
      { columnas: ["tokenHash"], aplica: (f) => f.tokenHash !== null && f.tokenHash !== undefined },
    ],
    fotofficePresupuestoAjustes: [{ columnas: ["workspaceId"] }],
    fotofficePropuestaModelo: [{ columnas: ["workspaceId", "categoryId"] }],
    fotofficePropuestaBorradorAuto: [{ columnas: ["workspaceId", "categoryId"] }],
    // Etapa 3.
    cashCategory: [{ columnas: ["workspaceId", "kind", "name"] }],
    fotofficeRubro: [{ columnas: ["categoryId"] }],
    // Los de la migración de pedidos (los que admiten nulo, sólo con valor, como en Postgres).
    fotofficePedido: [
      { columnas: ["workspaceId", "number"] },
      { columnas: ["presupuestoId"], aplica: (f) => f.presupuestoId !== null && f.presupuestoId !== undefined },
      { columnas: ["accessTokenHash"], aplica: (f) => f.accessTokenHash !== null && f.accessTokenHash !== undefined },
      // Como en la migración: único parcial (workspaceId, altaKey) donde altaKey no es null.
      { columnas: ["workspaceId", "altaKey"], aplica: (f) => f.altaKey !== null && f.altaKey !== undefined },
    ],
    fotofficeCobro: [
      { columnas: ["workspaceId", "receiptNumber"] },
      { columnas: ["receiptTokenHash"] },
      { columnas: ["cashMovementId"], aplica: (f) => f.cashMovementId !== null && f.cashMovementId !== undefined },
      { columnas: ["voidCashMovementId"], aplica: (f) => f.voidCashMovementId !== null && f.voidCashMovementId !== undefined },
      { columnas: ["providerPaymentRef"], aplica: (f) => f.providerPaymentRef !== null && f.providerPaymentRef !== undefined },
      { columnas: ["workspaceId", "idempotencyKey"], aplica: (f) => f.idempotencyKey !== null && f.idempotencyKey !== undefined },
    ],
    fotofficeCobroImputacion: [{ columnas: ["cobroId", "cuotaId"] }],
    // Entrega B1: los de la migración de cuentas a pagar.
    fotofficeCuentaPagar: [
      { columnas: ["paidCashMovementId"], aplica: (f) => f.paidCashMovementId !== null && f.paidCashMovementId !== undefined },
      { columnas: ["voidCashMovementId"], aplica: (f) => f.voidCashMovementId !== null && f.voidCashMovementId !== undefined },
      { columnas: ["workspaceId", "idempotencyKey"], aplica: (f) => f.idempotencyKey !== null && f.idempotencyKey !== undefined },
    ],
    // El vencimiento es una fecha: se compara por valor (`igual`).
    fotofficeCuotaRecordatorio: [{ columnas: ["cuotaId", "dueDate", "kind"] }],
    fotofficePedidoAjustes: [{ columnas: ["workspaceId"] }],
    // Etapa 4, Entrega A: los de la migración de proyectos (los que admiten nulo, sólo con valor).
    fotofficeProyecto: [
      { columnas: ["workspaceId", "number"] },
      {
        columnas: ["pedidoId", "pedidoItemIndex", "circuitId"],
        aplica: (f) => f.pedidoId !== null && f.pedidoId !== undefined && f.pedidoItemIndex !== null && f.pedidoItemIndex !== undefined,
      },
    ],
    fotofficeProyectoRol: [{ columnas: ["workspaceId", "name"] }],
    fotofficeProyectoAdjunto: [{ columnas: ["storageKey"] }],
    fotofficeProyectoEtapaPlan: [{ columnas: ["proyectoId", "stageId"] }],
    // Etapa 4, Entrega B: los de la migración de agenda (los que admiten nulo, sólo con valor).
    fotofficeCitaTipo: [{ columnas: ["workspaceId", "name"] }],
    fotofficeCita: [
      { columnas: ["workspaceId", "googleEventId"], aplica: (f) => f.googleEventId !== null && f.googleEventId !== undefined },
      {
        columnas: ["pedidoId", "pedidoItemIndex", "reglaId"],
        aplica: (f) =>
          f.pedidoId !== null && f.pedidoId !== undefined && f.pedidoItemIndex !== null && f.pedidoItemIndex !== undefined &&
          f.reglaId !== null && f.reglaId !== undefined,
      },
    ],
    fotofficeAgendaAjustes: [{ columnas: ["workspaceId"] }],
    fotofficeCitaRecordatorio: [{ columnas: ["citaId", "startAt"] }],
    // Etapa 5: los de la migración de contratos.
    fotofficeContratoPlantilla: [{ columnas: ["workspaceId", "name"] }],
    fotofficePedidoContratante: [{ columnas: ["pedidoId", "orden"] }],
    fotofficeContrato: [
      { columnas: ["workspaceId", "number"] },
      { columnas: ["currentVersionId"], aplica: (f) => f.currentVersionId !== null && f.currentVersionId !== undefined },
    ],
    fotofficeContratoVersion: [{ columnas: ["contratoId", "number"] }],
    fotofficeContratoFirmante: [{ columnas: ["tokenHash"] }],
    fotofficeContratoAjustes: [{ columnas: ["workspaceId"] }],
    fotofficeClfVinculo: [
      { columnas: ["pedidoId"], aplica: (f) => f.pedidoId !== null && f.pedidoId !== undefined },
      { columnas: ["proyectoId"], aplica: (f) => f.proyectoId !== null && f.proyectoId !== undefined },
    ],
    // Etapa 7: los de la migración de galerías.
    fotofficeGaleria: [{ columnas: ["workspaceId", "number"] }],
    fotofficeGaleriaCliente: [
      { columnas: ["tokenHash"] },
      { columnas: ["galeriaId", "clientId"], aplica: (f) => f.clientId !== null && f.clientId !== undefined },
    ],
    fotofficeGaleriaSeleccion: [{ columnas: ["galeriaClienteId", "fotoId"] }],
    // Entrega C: único por galería y número, una sola ronda abierta por galería y una decisión por cliente y ronda.
    fotofficeGaleriaRonda: [{ columnas: ["galeriaId", "number"] }, { columnas: ["galeriaId"], aplica: (f) => f.status === "ABIERTA" }],
    fotofficeGaleriaDecision: [{ columnas: ["galeriaClienteId", "rondaId"] }],
    fotofficeGaleriaAjustes: [{ columnas: ["workspaceId"] }],
    fotofficeGaleriaCompra: [
      { columnas: ["providerPaymentRef"], aplica: (f) => f.providerPaymentRef !== null && f.providerPaymentRef !== undefined },
      { columnas: ["cashMovementId"], aplica: (f) => f.cashMovementId !== null && f.cashMovementId !== undefined },
    ],
    fotofficeGaleriaCompraFoto: [{ columnas: ["compraId", "fotoId"] }],
    // Caja: el depósito automático es idempotente por (sourceModule, sourceRef); un asiento se anula una vez.
    cashMovement: [
      { columnas: ["sourceModule", "sourceRef"], aplica: (f) => f.sourceRef !== null && f.sourceRef !== undefined },
      { columnas: ["reversesMovementId"], aplica: (f) => f.reversesMovementId !== null && f.reversesMovementId !== undefined },
    ],
    workspaceFeatureModule: [{ columnas: ["workspaceId", "moduleKey"] }],
    workspaceModuleFee: [{ columnas: ["workspaceId", "moduleKey"] }],
    digitalizacionComision: [{ columnas: ["cobroId"] }, { columnas: ["ledgerEntryId"] }],
    fotofficePerfilPrecios: [{ columnas: ["workspaceId"] }],
    fotofficePerfilPreciosSocio: [{ columnas: ["userId"] }],
    fotofficeCobroAjustes: [{ columnas: ["workspaceId"] }],
    // Como en la migración: una abierta por cuota y un monto único que no se repite entre las abiertas.
    fotofficeEsperaPago: [
      { columnas: ["cuotaId"], aplica: (f) => f.estado === "ESPERANDO" },
      { columnas: ["workspaceId", "importeUnicoArs"], aplica: (f) => f.estado === "ESPERANDO" && f.importeUnicoArs !== null && f.importeUnicoArs !== undefined },
    ],
    // Bandeja de WhatsApp: los de la migración (el de mensajes, sólo con waMessageId, como en Postgres).
    fotofficeWaConexion: [
      { columnas: ["workspaceId"] },
      { columnas: ["phoneNumberId"], aplica: (f) => f.phoneNumberId !== null && f.phoneNumberId !== undefined },
      { columnas: ["igAccountId"], aplica: (f) => f.igAccountId !== null && f.igAccountId !== undefined },
    ],
    fotofficeWaChat: [{ columnas: ["workspaceId", "canal", "waId"] }],
    fotofficeWaRespuestaRapida: [{ columnas: ["workspaceId", "atajo"] }],
    fotofficeWaTelegramAviso: [{ columnas: ["conexionId", "telegramChatId", "telegramMessageId"] }],
    fotofficeMetaAnuncio: [{ columnas: ["workspaceId", "adId"] }],
    // Testimonios: el hash del token y la clave del pedido automático son únicos (la clave, sólo si hay).
    fotofficeTestimonioInvitacion: [
      { columnas: ["tokenHash"] },
      { columnas: ["claveIdempotencia"], aplica: (f) => f.claveIdempotencia !== null && f.claveIdempotencia !== undefined },
    ],
    fotofficeTestimonioAjustes: [{ columnas: ["workspaceId"] }],
    fotofficeMailingSettings: [{ columnas: ["workspaceId"] }],
    fotofficeEmailCampaign: [{ columnas: ["dedupeKey"] }],
    fotofficeEmailDelivery: [{ columnas: ["campaignId", "email"] }],
    fotofficeEmailOptOut: [{ columnas: ["workspaceId", "email", "topic"] }],
    fotofficeWaMensaje: [
      { columnas: ["workspaceId", "waMessageId"], aplica: (f) => f.waMessageId !== null && f.waMessageId !== undefined },
      { columnas: ["chatId", "clientToken"], aplica: (f) => f.clientToken !== null && f.clientToken !== undefined },
    ],
  };

  /**
   * `where` de un `findUnique`/`update`/`upsert`: aplana las claves compuestas de Prisma
   * (`workspaceId_clientNumber: { workspaceId, clientNumber }`) a igualdades comunes.
   */
  function aplanarUnico(where: Where): Where {
    const out: Where = {};
    for (const [k, v] of Object.entries(where)) {
      if (k.includes("_") && v && typeof v === "object" && !(v instanceof Date)) Object.assign(out, v);
      else out[k] = v;
    }
    return out;
  }

  function verificarUnicidad(tabla: Tabla, f: Fila) {
    for (const u of UNICOS[tabla] ?? []) {
      if (u.aplica && !u.aplica(f)) continue;
      const choca = datos[tabla].some((x) => x !== f && (!u.aplica || u.aplica(x)) && u.columnas.every((c) => igual(x[c], f[c])));
      if (choca) throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
    }
  }

  function insertar(tabla: Tabla, data: Fila): Fila {
    const f: Fila = { id: `${tabla}-${++secuencia}`, ...(DEFECTOS[tabla]?.() ?? {}), ...(clonar(data) as Fila) };
    verificarUnicidad(tabla, f);
    datos[tabla].push(f);
    return f;
  }

  /** Como Prisma: `{ increment: n }` / `{ decrement: n }` cambian el valor actual en vez de reemplazarlo. */
  function aplicarDatos(fila: Fila, data: Fila) {
    for (const [k, v] of Object.entries(clonar(data) as Fila)) {
      const op = v && typeof v === "object" && !(v instanceof Date) ? (v as { increment?: unknown; decrement?: unknown }) : null;
      if (typeof op?.increment === "number") fila[k] = ((fila[k] as number | null) ?? 0) + op.increment;
      else if (typeof op?.decrement === "number") fila[k] = ((fila[k] as number | null) ?? 0) - op.decrement;
      else fila[k] = v;
    }
  }

  function delegado(tabla: Tabla) {
    return {
      findFirst: async (a: { where?: Where; select?: Record<string, boolean>; orderBy?: Orden | Orden[] } = {}) => {
        const f = ordenar(datos[tabla].filter((x) => cumple(x, a.where)), a.orderBy)[0];
        return f ? elegir(f, a.select) : null;
      },
      findFirstOrThrow: async (a: { where?: Where; select?: Record<string, boolean> } = {}) => {
        const f = datos[tabla].find((x) => cumple(x, a.where));
        if (!f) throw Object.assign(new Error("No record was found"), { code: "P2025" });
        return elegir(f, a.select);
      },
      findMany: async (a: { where?: Where; select?: Record<string, boolean>; orderBy?: Orden | Orden[]; take?: number; skip?: number } = {}) =>
        ordenar(datos[tabla].filter((x) => cumple(x, a.where)), a.orderBy).slice(a.skip ?? 0, (a.skip ?? 0) + (a.take ?? Infinity)).map((x) => elegir(x, a.select)),
      count: async (a: { where?: Where } = {}) => datos[tabla].filter((x) => cumple(x, a.where)).length,
      findUnique: async (a: { where: Where; select?: Record<string, boolean> }) => {
        const f = datos[tabla].find((x) => cumple(x, aplanarUnico(a.where)));
        return f ? elegir(f, a.select) : null;
      },
      findUniqueOrThrow: async (a: { where: Where; select?: Record<string, boolean> }) => {
        const f = datos[tabla].find((x) => cumple(x, aplanarUnico(a.where)));
        if (!f) throw Object.assign(new Error("No record was found"), { code: "P2025" });
        return elegir(f, a.select);
      },
      /** Como Prisma: el `where` es único y, si no hay fila, lanza P2025. */
      update: async (a: { where: Where; data: Fila; select?: Record<string, boolean> }) => {
        const f = datos[tabla].find((x) => cumple(x, aplanarUnico(a.where)));
        if (!f) throw Object.assign(new Error("Record to update not found"), { code: "P2025" });
        // Como Postgres: si el cambio choca con un único, la fila queda como estaba.
        const antes = { ...f };
        aplicarDatos(f, a.data);
        try {
          verificarUnicidad(tabla, f);
        } catch (e) {
          for (const k of Object.keys(f)) delete f[k];
          Object.assign(f, antes);
          throw e;
        }
        return elegir(f, a.select);
      },
      upsert: async (a: { where: Where; create: Fila; update: Fila; select?: Record<string, boolean> }) => {
        const f = datos[tabla].find((x) => cumple(x, aplanarUnico(a.where)));
        if (!f) return elegir(insertar(tabla, a.create), a.select);
        aplicarDatos(f, a.update);
        verificarUnicidad(tabla, f);
        return elegir(f, a.select);
      },
      /** Mínimo: agrupa por columnas; `_count` es `true`, `{ _all: true }` o `{ columna: true }` (las filas donde no es null). */
      groupBy: async (a: { by: string[]; where?: Where; _count?: true | Record<string, true>; _sum?: Record<string, true> }) => {
        const grupos = new Map<string, Fila>();
        const columnas = typeof a._count === "object" ? Object.keys(a._count).filter((c) => c !== "_all") : [];
        const noNulas = new Map<string, Record<string, number>>();
        for (const x of datos[tabla].filter((f) => cumple(f, a.where))) {
          const clave = JSON.stringify(a.by.map((c) => x[c] ?? null));
          const g = grupos.get(clave) ?? { ...Object.fromEntries(a.by.map((c) => [c, x[c] ?? null])), _count: 0 };
          g._count = (g._count as number) + 1;
          const nn = noNulas.get(clave) ?? Object.fromEntries(columnas.map((c) => [c, 0]));
          for (const c of columnas) if (x[c] !== null && x[c] !== undefined) nn[c]! += 1;
          noNulas.set(clave, nn);
          if (a._sum) {
            const suma = (g._sum ?? {}) as Record<string, number>;
            for (const c of Object.keys(a._sum)) suma[c] = (suma[c] ?? 0) + Number(x[c] ?? 0);
            g._sum = suma;
          }
          grupos.set(clave, g);
        }
        // Como Prisma: `_count: true` da un número; `_count: { _all: true }`, un objeto.
        return [...grupos.entries()].map(([k, g]) => (typeof a._count === "object" ? { ...g, _count: { ...(a._count._all ? { _all: g._count } : {}), ...noNulas.get(k) } } : g));
      },
      /** Mínimo: sólo `_max` de columnas numéricas (null si no hay filas). */
      /** Mínimo: `_max` y `_sum` de columnas numéricas (null si no hay filas, como Prisma). */
      aggregate: async (a: { where?: Where; _max?: Record<string, true>; _sum?: Record<string, boolean> } = {}) => {
        const filas = datos[tabla].filter((x) => cumple(x, a.where));
        const _max = Object.fromEntries(Object.keys(a._max ?? {}).map((c) => {
          const v = filas.map((x) => x[c]).filter((x): x is number => typeof x === "number");
          return [c, v.length ? Math.max(...v) : null];
        }));
        const _sum = Object.fromEntries(
          // Los Decimal llegan como texto ("-200.00"): se suman en centavos para no arrastrar la coma flotante.
          Object.keys(a._sum ?? {}).map((c) => [c, filas.length === 0 ? null : filas.reduce((s, f) => s + Math.round(Number(f[c] ?? 0) * 100), 0) / 100]),
        );
        return { _max, _sum };
      },
      create: async (a: { data: Fila; select?: Record<string, boolean> }) => elegir(insertar(tabla, a.data), a.select),
      /** Con `skipDuplicates` (ON CONFLICT DO NOTHING) saltea las filas que chocan con un único. */
      createMany: async (a: { data: Fila[]; skipDuplicates?: boolean }) => {
        let count = 0;
        for (const d of a.data) {
          try {
            insertar(tabla, d);
            count++;
          } catch (e) {
            if (!a.skipDuplicates || (e as { code?: unknown }).code !== "P2002") throw e;
          }
        }
        return { count };
      },
      updateMany: async (a: { where?: Where; data: Fila }) => {
        const hits = datos[tabla].filter((x) => cumple(x, a.where));
        for (const h of hits) {
          aplicarDatos(h, a.data);
          verificarUnicidad(tabla, h);
        }
        return { count: hits.length };
      },
      deleteMany: async (a: { where?: Where } = {}) => {
        const antes = datos[tabla].length;
        datos[tabla] = datos[tabla].filter((x) => !cumple(x, a.where));
        return { count: antes - datos[tabla].length };
      },
    };
  }

  type Delegado = ReturnType<typeof delegado>;
  /** Los métodos reales de cada tabla. Lo usan el `prisma` global y cada `tx`. */
  const tablas = Object.fromEntries(TABLAS.map((t) => [t, delegado(t)])) as Record<Tabla, Delegado>;
  let abiertas = 0;

  /** Cliente que llama a `tablas` en el momento (así ve los reemplazos) si `permitido()` lo deja. */
  /** SQL crudo recibido (`$executeRaw` sólo se registra: el bloqueo de la base real acá no hace nada). */
  const sql: { texto: string; valores: unknown[] }[] = [];
  /** Se llama con cada SQL crudo ($executeRaw y $queryRaw), dentro de la transacción: sirve para simular otra corrida. */
  const ganchos: { alEjecutarSql: ((texto: string, valores: unknown[]) => void) | null } = { alEjecutarSql: null };

  function cliente(permitido: () => string | null): Record<string, unknown> {
    const c: Record<string, unknown> = Object.fromEntries(
      TABLAS.map((t) => [
        t,
        new Proxy({}, {
          get: (_o, metodo: string) => async (...args: unknown[]) => {
            const error = permitido();
            if (error) throw new Error(error);
            return (tablas[t] as unknown as Record<string, (...a: unknown[]) => unknown>)[metodo]!(...args);
          },
        }),
      ]),
    );
    c.$executeRaw = async (partes: TemplateStringsArray, ...valores: unknown[]) => {
      const error = permitido();
      if (error) throw new Error(error);
      const texto = partes.join("$");
      sql.push({ texto, valores });
      ganchos.alEjecutarSql?.(texto, valores);
      return 1;
    };
    c.$queryRaw = async (crudo: TemplateStringsArray | { strings: readonly string[]; values: unknown[] }, ...resto: unknown[]) => {
      const error = permitido();
      if (error) throw new Error(error);
      // Como Prisma: acepta la plantilla etiquetada o un `Prisma.sql` ya armado (`{ strings, values }`).
      const [partes, valores] = Array.isArray(crudo) ? [crudo as readonly string[], resto] : [(crudo as { strings: readonly string[] }).strings, (crudo as { values: unknown[] }).values];
      const texto = partes.join("$");
      sql.push({ texto, valores });
      ganchos.alEjecutarSql?.(texto, valores);
      return emularConsulta(texto, valores);
    };
    return c;
  }

  /**
   * Sólo emula el SQL crudo que el motor usa, reconocido por su comentario; cualquier otro
   * lanza. "consultas-sin-recorrido": consultas del workspace sin ningún recorrido de venta;
   * "consultas-sin-numero" y "consultas-pendientes": las de la numeración de Captación (0.5).
   */
  function emularConsulta(texto: string, valores: unknown[]): unknown[] {
    if (texto.includes("clientes-por-telefono")) {
      const [workspaceId, fin] = valores;
      return datos.client
        .filter((c) => c.workspaceId === workspaceId && typeof c.phone === "string" && c.phone.replace(/\D/g, "").slice(-6) === fin)
        .map((c) => ({ id: c.id, phone: c.phone }));
    }
    // `lockStockRows`: el `FOR UPDATE` de productos y talles acá no bloquea nada.
    if (texto.includes("FOR UPDATE") && /FROM "(Product|ProductVariant)"/.test(texto)) return [];
    // El candado de la propuesta de compra (Stock): acá no bloquea, sólo devuelve la fila (id y espacio).
    if (texto.includes("FOR UPDATE") && texto.includes('FROM "FotofficePropuestaCompra"')) {
      const [id, ws] = valores;
      return datos.fotofficePropuestaCompra.filter((p) => p.id === id && p.workspaceId === ws).map((p) => ({ id: p.id, estado: p.estado }));
    }
    // El candado de la entrega de videos (acá no hay concurrencia: sólo lee).
    if (texto.includes("FOR UPDATE") && texto.includes('FROM "DigitalizacionEntrega"')) return [];
    if (texto.includes("numeracion-asignar")) return emularAsignacion(valores);
    // «Mi día»: proyectos del workspace con fecha de evento cuyo mes y día está en la lista ("MM-DD").
    if (texto.includes("mi-dia-aniversarios")) {
      const [ws, mesesDias] = valores as [string, string[]];
      return datos.fotofficeProyecto
        .filter((p) => p.workspaceId === ws && p.eventDate instanceof Date && mesesDias.includes((p.eventDate as Date).toISOString().slice(5, 10)))
        .map((p) => ({ id: p.id }));
    }
    if (texto.includes("numeracion-candado")) return emularCandado(valores);
    if (texto.includes("numeracion-anio-anterior")) return emularAnioAnterior(valores);
    const workspaceId = valores[0];
    const tieneRecorrido = (l: Fila) =>
      datos.fotofficeJourney.some(
        (j) => j.workspaceId === l.workspaceId && j.subjectType === "CAPTACION" && j.subjectId === l.id && j.kind === "VENTA",
      );
    const tieneNumero = (l: Fila) => datos.fotofficeRecordNumber.some((r) => r.entityType === "CONSULTA" && r.entityId === l.id);
    const delWorkspace = datos.serviceSalesLead.filter((l) => l.workspaceId === workspaceId);
    // "consultas-pendientes: cuenta": sin recorrido de venta o sin número.
    if (texto.includes("consultas-pendientes: cuenta")) {
      return [{ n: BigInt(delWorkspace.filter((l) => !tieneRecorrido(l) || !tieneNumero(l)).length) }];
    }
    // "consultas-sin-numero": lista (workspaceId, límite) u otra (workspaceId, id a excluir).
    if (texto.includes("consultas-sin-numero: lista")) {
      return ordenar(delWorkspace.filter((l) => !tieneNumero(l)), [{ createdAt: "asc" }, { id: "asc" }])
        .slice(0, valores[1] as number)
        .map((l) => elegir(l, { id: true, createdAt: true }));
    }
    if (texto.includes("consultas-sin-numero: otra")) {
      return delWorkspace.some((l) => l.id !== valores[1] && !tieneNumero(l)) ? [{ hay: 1 }] : [];
    }
    // "consultas-sin-ficha" (etapa 1): consultas sin `FotofficeConsulta`. Lista (workspaceId,
    // límite) o cuenta (workspaceId).
    const sinFicha = () => delWorkspace.filter((l) => !datos.fotofficeConsulta.some((c) => c.leadId === l.id));
    if (texto.includes("consultas-sin-ficha: cuenta")) return [{ n: BigInt(sinFicha().length) }];
    if (texto.includes("consultas-sin-ficha: lista")) {
      return ordenar(sinFicha(), [{ createdAt: "asc" }, { id: "asc" }])
        .slice(0, valores[1] as number)
        .map((l) => elegir(l))
        .map((l) => ({
          id: l.id, name: l.name, email: l.email ?? null, phone: l.phone ?? null, eventType: l.eventType,
          eventDate: l.eventDate ?? null, eventLocation: l.eventLocation ?? null,
        }));
    }
    if (!texto.includes("consultas-sin-recorrido")) throw new Error("SQL crudo no emulado en la base en memoria");
    const sinRecorrido = delWorkspace.filter((l) => !tieneRecorrido(l));
    if (texto.includes("consultas-sin-recorrido: cuenta")) return [{ n: BigInt(sinRecorrido.length) }];
    const [, conPerdidas, limite] = valores as [string, boolean, number];
    return ordenar(sinRecorrido.filter((l) => conPerdidas || l.status !== "LOST"), [{ createdAt: "asc" }, { id: "asc" }])
      .slice(0, limite)
      .map((l) => elegir(l, { id: true, status: true, createdAt: true, updatedAt: true }));
  }

  /**
   * "numeracion-candado": el SELECT … FOR UPDATE de `lib/numeracion/asignar.ts` (acá no hay
   * concurrencia: sólo lee). Parámetros: workspaceId y key.
   */
  function emularCandado(valores: unknown[]): unknown[] {
    const [ws, key] = valores as [string, string];
    const s = datos.fotofficeSequence.find((x) => x.workspaceId === ws && x.key === key);
    if (!s) return [];
    return [{ prefix: s.prefix, withYear: s.withYear, digits: s.digits, currentYear: s.currentYear === null ? null : BigInt(s.currentYear as number) }];
  }

  /**
   * "numeracion-anio-anterior": MAX(value) + 1 de los números de ese año. Parámetros: workspaceId,
   * key y año. Devuelve `value` como bigint.
   */
  function emularAnioAnterior(valores: unknown[]): unknown[] {
    const [ws, key, anio] = valores as [string, string, number];
    const usados = datos.fotofficeRecordNumber
      .filter((r) => r.workspaceId === ws && r.sequenceKey === key && r.year === anio)
      .map((r) => r.value as number);
    return [{ value: BigInt(Math.max(0, ...usados) + 1) }];
  }

  /**
   * "numeracion-asignar": el UPDATE … RETURNING de `lib/numeracion/asignar.ts`. Parámetros: el
   * año (CASE, subconsulta, currentYear), workspaceId, key y el año de la condición final (no
   * actualiza si la secuencia lleva año y su año es posterior). Devuelve lo mismo que el
   * RETURNING (con `value` y `year` como bigint, como puede llegar de Prisma).
   */
  function emularAsignacion(valores: unknown[]): unknown[] {
    const [anio, , , ws, key, anioCondicion] = valores as [number, number, number, string, string, number];
    const s = datos.fotofficeSequence.find((x) => x.workspaceId === ws && x.key === key);
    if (!s) return [];
    if (s.withYear && s.currentYear !== null && (s.currentYear as number) > anioCondicion) return [];
    if (s.withYear && s.currentYear !== anio) {
      const usados = datos.fotofficeRecordNumber
        .filter((r) => r.workspaceId === ws && r.sequenceKey === key && r.year === anio)
        .map((r) => r.value as number);
      s.nextValue = Math.max(0, ...usados) + 2;
    } else {
      s.nextValue = (s.nextValue as number) + 1;
    }
    s.currentYear = s.withYear ? anio : null;
    return [{
      value: BigInt((s.nextValue as number) - 1),
      year: s.currentYear === null ? null : BigInt(s.currentYear as number),
      prefix: s.prefix, withYear: s.withYear, digits: s.digits,
    }];
  }

  /** La foto de la transacción abierta (lo que se restaura si lanza). */
  let fotoAbierta: Record<Tabla, Fila[]> | null = null;

  const FUERA = "uso de prisma fuera de la transacción";
  const prisma: Record<string, unknown> = cliente(() => (abiertas > 0 ? FUERA : null));
  prisma.$transaction = async (fn: ((tx: unknown) => Promise<unknown>) | Promise<unknown>[], opciones?: unknown) => {
    // Forma de lista: las operaciones ya se lanzaron al armarla (la base en memoria no las difiere).
    if (Array.isArray(fn)) return Promise.all(fn);
    if (abiertas > 0) throw new Error(FUERA);
    transacciones.push({ opciones });
    const foto = Object.fromEntries(TABLAS.map((t) => [t, datos[t].map((f) => clonar(f) as Fila)])) as Record<Tabla, Fila[]>;
    let viva = true;
    const tx = cliente(() => (viva ? null : "uso de tx con la transacción ya terminada"));
    fotoAbierta = foto;
    abiertas++;
    try {
      return await fn(tx);
    } catch (error) {
      for (const t of TABLAS) datos[t] = foto[t];
      throw error;
    } finally {
      viva = false;
      abiertas--;
      fotoAbierta = null;
    }
  };

  return {
    prisma,
    /** Para simular fallas o carreras: reemplazar un método acá lo cambia para `prisma` y para `tx`. */
    tablas,
    sql,
    ganchos,
    datos,
    transacciones,
    /** Inserta una fila de prueba con los valores por defecto de su tabla. */
    agregar: (tabla: Tabla, fila: Fila) => insertar(tabla, fila),
    /**
     * Inserta una fila como si OTRA transacción la hubiera confirmado: si hay una transacción
     * abierta y lanza, la fila queda (no se deshace con la foto). Sirve para simular carreras
     * que se resuelven con un índice único.
     */
    agregarDeOtraTransaccion: (tabla: Tabla, fila: Fila) => {
      const f = insertar(tabla, fila);
      fotoAbierta?.[tabla].push(clonar(f) as Fila);
      return f;
    },
    vaciar: () => {
      for (const t of TABLAS) datos[t] = [];
      transacciones.length = 0;
      abiertas = 0;
      fotoAbierta = null;
      sql.length = 0;
      ganchos.alEjecutarSql = null;
    },
  };
}
