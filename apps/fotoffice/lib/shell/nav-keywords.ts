/**
 * Las palabras que la gente usa de verdad, por ruta del menú.
 *
 * Es lo que separa un buscador que sirve de uno decorativo: nadie escribe el nombre del menú,
 * escribe la palabra que tiene en la cabeza. "Plata" tiene que llegar a Cobros.
 *
 * Vive separado del menú porque va a crecer cada vez que alguien no encuentre algo, y crecer
 * acá no obliga a tocar la navegación. Una ruta que no figura igual se encuentra por su
 * título, su sección y su descripción.
 */
export const NAV_KEYWORDS: Record<string, string[]> = {
  // Inicio
  "/workspace": ["panel", "principal", "tablero", "resumen", "home", "portada"],

  // Socios
  "/members": ["usuarios", "gente", "padron", "altas", "asociados", "afiliados", "listado", "buscar socio"],
  "/members/solicitudes": ["pedidos", "asociarse", "pendientes", "aprobar", "nuevos socios", "inscripcion"],
  "/members/cuotas": ["pagos", "deuda", "morosos", "vencimiento", "plata", "cobranza", "pagaron", "deben"],
  "/members/carnets": ["credencial", "tarjeta", "identificacion", "imprimir"],
  "/members/disenador": ["diseño", "plantilla", "placas", "editor"],
  "/members/categories": ["profesional", "estudiante", "honorario", "tipos de socio"],
  "/members/box": ["caja", "cajas", "kit", "materiales", "envio", "envios", "correo", "seguimiento", "beneficio"],
  "/members/cuotas/configuracion": ["valor", "precio", "monto", "vencimiento", "calendario", "aumento"],

  // Sorteos
  "/sorteos": ["premios", "rifa", "ganadores", "concurso", "aliados", "marcas"],
  "/sorteos/entregas": ["premios", "ganadores", "entregar", "retirar"],

  // Comisión
  "/gobierno": ["comision directiva", "proyectos", "etapas", "gestion"],
  "/gobierno/tareas": ["pendientes", "delegar", "vencidas", "responsables"],
  "/gobierno/reuniones": ["acta", "temario", "asamblea", "orden del dia"],
  "/gobierno/tipos": ["plantillas", "modelos de proyecto"],

  // Comunicación
  "/comunicacion/placas": ["bienvenida", "redes", "instagram", "publicar", "nuevo socio"],
  "/comunicacion/placas/socio-de-la-semana": ["destacado", "viernes", "redes", "instagram"],
  "/comunicacion/campanas": ["mail", "email", "newsletter", "correo masivo", "difusion", "envio"],
  "/comunicacion/fechas": ["cumpleaños", "aniversario", "saludos", "feriados", "efemerides"],
  "/comunicacion/correo": ["mail", "email", "avisos", "notificaciones", "envios"],
  "/comunicacion/plantillas": ["diseño", "placas", "plantilla"],
  "/comunicacion/historias": ["instagram", "stories", "historias", "aniversarios", "cumpleaños", "dnxestudio", "dnxfotografia"],

  // Coberturas
  "/coberturas": ["eventos", "pedidos", "convocatorias", "fotografos"],
  "/coberturas/colaboradores": ["fotografos", "voluntarios", "habilitados"],

  // Cursos
  "/capacitaciones": ["estudiar", "manual", "curso interno", "entrenamiento", "ventas", "escuchar"],
  "/dashboard/courses": ["capacitacion", "talleres", "clases", "ediciones", "workshop"],
  "/dashboard/mercado-de-cursos": ["reventa", "revender", "otros cursos", "acuerdos"],
  "/dashboard/cobros-de-cursos": ["plata", "comision", "liquidacion", "ganancias"],
  "/dashboard/sales": ["cobros", "facturacion", "vendido"],
  "/courses/teachers": ["profesores", "instructores", "dictan"],
  "/courses/leads": ["alumnos", "anotados", "interesados", "inscriptos"],
  "/evaluaciones": ["notas", "calificaciones", "examenes", "trabajos practicos"],
  "/registro-docente": ["escuela", "curso", "asistencia", "lista", "notas", "mi escuela", "estudiantes", "trimestre"],
  "/courses/settings": ["ajustes", "moneda", "comision"],

  "/ventas/analisis": ["análisis", "analisis", "estadísticas", "horas pico", "mejores días", "más vendidos", "ranking", "informe de ventas"],
  "/ventas/comisiones": ["comisión", "comision", "comisiones", "incentivo", "ganancia del equipo", "vendedora"],
  "/ventas/costos": ["costos", "costo", "margen", "ganancia", "proveedor", "lista de precios", "listas", "la isla", "fotolag", "roman", "redondeo", "actualizar precios"],
  "/foto-carnet": ["foto carnet", "fotocarnet", "recortar", "recorte", "encuadrar", "dni", "pasaporte", "plancha", "4x4", "imprimir"],
  "/probador/marcos": ["marcos del probador", "modelos de marco", "foto de frente", "vgo", "portarretratos"],
  "/probador": ["probador", "cuadro", "cuadros", "díptico", "diptico", "tríptico", "triptico", "pared", "marco", "paspartú", "living", "galería"],
  "/recuperacion": ["recuperar", "recuperación", "tarjeta", "tarjetas", "memoria", "sd", "borradas", "formateada", "rescatar", "fotos perdidas"],
  "/eventos": ["eventos", "inscriptos", "congreso", "entradas", "acreditación", "asistentes", "jornada", "workshop"],
  "/en-vivo": ["vivo", "en vivo", "transmitir", "transmision", "transmisión", "live", "obs", "streaming", "youtube", "instagram", "tiktok", "grabacion", "clase en vivo"],
  "/polaroid": ["polaroid", "polaroids", "instax", "marco", "textura", "plancha", "imprimir", "foto con texto"],
  "/ventas/impresiones": ["imprimir", "impresion", "cola", "para imprimir", "kodak", "epson", "carnet", "reimprimir"],
  "/fotolibros": ["fotolibro", "fotolibros", "album", "libro", "pliego", "pliegos", "diseñar", "maquetar", "la isla", "roman", "copy express"],
  "/ventas/impresion/configuracion": ["impresoras", "kodak", "epson", "nitidez", "hojas", "tamanos", "papel"],

  // Informes
  "/informes": ["tablero", "resumen", "informes", "por cobrar", "por pagar", "saldo", "finanzas", "dinero", "balance"],
  "/informes/eventos": ["eventos", "por evento", "ingresos", "egresos", "ganancia", "costos", "cobrar", "pagar", "margen", "rentabilidad", "bodas", "quince", "cuanto gane"],
  "/informes/cronograma": ["cronograma", "calendario de pagos", "cobros", "pagos", "vencimientos", "semana", "a cobrar", "a pagar", "proveedores", "deudas"],
  "/informes/resultados": ["ganancia", "perdida", "ingresos", "costos", "gastos", "rubros", "meses", "balance", "estado de resultados", "devengado", "percibido"],
  "/informes/ventas": ["ventas", "vendido", "facturado", "pedidos", "productos", "clientes", "vendedor", "categoria", "origen", "por producto", "ranking"],
  "/informes/embudo": ["embudo", "consultas", "conversion", "ganadas", "perdidas", "abiertas", "leads", "captacion", "por categoria", "por origen", "cierre"],
  "/informes/flujo": ["proyeccion", "futuro", "cuanto va a haber", "cobros", "pagos", "vencimientos", "caja proyectada", "cashflow"],
  "/informes/monotributo": ["tope", "categoria", "facturacion", "arca", "afip", "limite", "topes"],
  "/informes/ajustes": ["saldo minimo", "tope", "categoria", "aviso", "configurar informes"],

  // Reservas
  "/reservas": ["turnos", "ocupacion", "semana", "calendario", "alquiler", "reservar"],
  "/reservas/espacios": ["alquiler", "salon", "sala", "estudio", "aula"],
  "/reservas/extras": ["equipamiento", "equipos", "accesorios", "luces"],
  "/reservas/configuracion": ["feriado", "cancelacion", "tarifas", "plazos", "precios"],

  // Agenda
  "/agenda": ["calendario", "citas", "reunion", "sesion", "evento", "turno", "semana", "mes", "recordatorio", "cumpleanos", "vencimientos"],

  // Consultas (antes Captación)
  "/dashboard/service-leads/forms": ["cotizacion", "presupuesto", "contacto", "formulario"],
  "/consultas": ["captacion", "bandeja", "tablero", "contactos", "interesados", "consultas", "cotizaciones", "presupuestos"],
  "/presupuestos": ["cotizacion", "cotizar", "precio", "cuanto cobro", "propuesta", "vencidos"],
  "/pedidos": ["pedido", "cobro", "cobrar", "cuotas", "recibo", "saldo", "seña", "sena"],
  "/contratos": ["contrato", "firma", "firmar", "firmado", "firmante", "pdf", "enviar contrato", "papel", "anular"],
  "/galerias": ["galeria", "galerias", "fotos", "seleccion", "elegir", "fotolibro", "subir fotos", "enlace", "cliente elige", "proof", "lightroom"],
  "/proyectos/inicio": ["proyecto", "trabajo", "entrega", "entregas", "tablero", "etapas", "tareas", "equipo", "atraso", "suspendido"],

  // Presencia pública
  "/website": ["web", "pagina", "sitio", "portal", "home publica", "constructor", "menu"],
  "/website/blog": ["articulos", "notas", "noticias", "publicar", "novedades"],
  "/website/testimonios": ["opiniones", "resenas", "comentarios", "reseñas", "moderar", "clientes", "alumnos"],
  "/website/dominio": ["dominio propio", "url", "direccion web", "dns"],

  // Institución
  "/workspace/configuracion": ["ajustes", "logo", "domicilio", "datos", "nombre", "configuracion"],
  "/workspace/configuracion/equipo": ["empleados", "personal", "invitar", "usuarios", "colaboradores", "acceso"],
  "/workspace/configuracion/comision": ["autoridades", "presidente", "tesorero", "secretario", "roles", "permisos"],
  "/workspace/configuracion/integraciones": ["conexiones", "servicios", "google", "whatsapp", "calendario", "contactos"],
  "/workspace/configuracion/cobros": ["plata", "dinero", "facturacion", "mercado pago", "mp", "cobrar", "cuenta bancaria"],

  // Plataforma
  "/admin": ["plataforma", "administracion"],
  "/admin/workspaces": ["instituciones", "organizaciones", "clubes"],
  "/admin/users": ["cuentas", "personas"],
  "/admin/owners": ["propietarios", "titulares", "duenos"],

  // Portal del socio
  "/portal": ["inicio", "panel", "resumen"],
  "/portal/carnet": ["credencial", "tarjeta", "qr"],
  "/portal/cuotas": ["pagar", "pagos", "deuda", "debo", "mercado pago", "plata"],
  "/portal/perfil": ["mis datos", "datos personales", "foto", "contraseña", "telefono", "direccion"],
  "/portal/portfolio": ["mis fotos", "galeria", "trabajos"],
  "/portal/beneficios": ["descuentos", "aliados", "promociones", "convenios"],
  "/portal/reservas": ["turno", "alquilar", "salon", "estudio", "reservar"],
  "/portal/coberturas": ["eventos", "convocatorias", "anotarme"],
  "/portal/sorteos": ["premios", "rifa", "participar"],
  "/portal/cursos": ["talleres", "clases", "inscribirme", "capacitacion"],
  "/portal/proyectos": ["comision", "gestion"],
  "/portal/tareas": ["pendientes", "asignadas"],
  "/portal/recomendados": ["proveedores", "aliados", "laboratorios", "comercios"],
};
