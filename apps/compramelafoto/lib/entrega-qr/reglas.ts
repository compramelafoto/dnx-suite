/**
 * QR único de entrega (reglas puras, sin base ni UI): quién es el que escanea, qué ve y qué puede
 * hacer con el pedido. Las rutas y la página `/q/[codigo]` llaman acá antes de tocar nada.
 */
import { nombreSinContacto } from "@/lib/orders/print-export/datos-del-cliente";

export type TipoDePedido = "COMUN" | "ESCOLAR_TIENDA" | "ESCOLAR_CANJE";
export type Actor = "ADMIN" | "FOTOGRAFO" | "EQUIPO" | "LAB" | "ESCUELA" | "CLIENTE" | "ANONIMO";
/** Paso unificado. Común: mapea PrintOrder.status; escolar: UbicacionEnEmbudo. */
export type Paso = "PREPARACION" | "PARA_IMPRIMIR" | "EN_LABORATORIO" | "PARA_ENTREGAR" | "ENTREGADO" | "CANCELADO";
export type Accion = "LISTO" | "ENTREGADO" | "RECIBIDO";

export type DatosParaActor = {
  sesion: { id: number; role: string; email: string | null; emailVerificado: boolean; labId?: number | null } | null;
  duenoId: number;
  comprador: { userId: number | null; email: string | null };
  /** schoolId del álbum; null en comunes. */
  schoolId: number | null;
  /** schoolIds donde la sesión es SchoolOrganizer ACTIVE. */
  escuelasDeLaSesion: number[];
  lab: { labId: number | null; cookieValida: boolean };
  /** Celular vinculado del estudio (cookie válida); null si no hay o no es de este fotógrafo. */
  equipo: { fotografoId: number } | null;
};

export type Reglas = {
  tipo: TipoDePedido;
  paso: Paso;
  pasoEscolar: string | null;
  retiraCliente: boolean;
  statusComun: string | null;
};

function normalizarCorreo(correo: string | null | undefined): string {
  return (correo ?? "").trim().toLowerCase();
}

/** Quién es el que escanea, en orden: admin, dueño, celular del equipo, laboratorio, escuela, cliente; si no, anónimo. */
export function actorDelQr(d: DatosParaActor): Actor {
  const s = d.sesion;
  if (s && (s.role === "ADMIN" || s.role === "SUPER_ADMIN")) return "ADMIN";
  if (s && s.id === d.duenoId) return "FOTOGRAFO";
  // El celular del equipo sólo vale para los pedidos de su propio fotógrafo.
  if (d.equipo && d.equipo.fotografoId === d.duenoId) return "EQUIPO";
  if (d.lab.cookieValida) return "LAB";
  if (s && d.lab.labId != null && s.labId === d.lab.labId) return "LAB";
  if (s && d.schoolId != null && d.escuelasDeLaSesion.includes(d.schoolId)) return "ESCUELA";
  if (s) {
    if (d.comprador.userId != null && s.id === d.comprador.userId) return "CLIENTE";
    const suyo = normalizarCorreo(s.email);
    if (s.emailVerificado && suyo && suyo === normalizarCorreo(d.comprador.email)) return "CLIENTE";
  }
  return "ANONIMO";
}

/** Estados del pedido común en los que ya terminó: nadie lo mueve desde el QR. */
const COMUN_TERMINADOS = new Set(["DELIVERED", "CANCELED", "RETIRED"]);
/** Estados desde los que se puede pasar a «Listo para retirar». */
const COMUN_ANTES_DE_LISTO = new Set(["CREATED", "IN_PRODUCTION", "READY", "SHIPPED"]);

/** El celular del equipo sólo marca «Listo para retirar»: lo que el fotógrafo puede, recortado a LISTO. */
function soloListo(acciones: Accion[]): Accion[] {
  return acciones.filter((a) => a === "LISTO");
}

function accionesComun(actor: Actor, r: Reglas): Accion[] {
  const status = r.statusComun ?? "";
  if (COMUN_TERMINADOS.has(status)) return [];
  switch (actor) {
    case "ADMIN":
    case "FOTOGRAFO":
      return COMUN_ANTES_DE_LISTO.has(status) ? ["LISTO", "ENTREGADO"] : ["ENTREGADO"];
    case "EQUIPO":
      return soloListo(accionesComun("FOTOGRAFO", r));
    case "LAB":
      return r.retiraCliente ? ["ENTREGADO"] : [];
    case "CLIENTE":
      return status === "READY_TO_PICKUP" ? ["RECIBIDO"] : [];
    default:
      return [];
  }
}

function accionesEscolar(actor: Actor, r: Reglas): Accion[] {
  const p = r.pasoEscolar;
  const paraListo = p === "PARA_IMPRIMIR" || p === "EN_IMPRENTA";
  switch (actor) {
    case "ADMIN":
    case "FOTOGRAFO": {
      const a: Accion[] = [];
      if (paraListo) a.push("LISTO");
      if (p === "EN_IMPRENTA" || p === "PARA_ENTREGAR") a.push("ENTREGADO");
      return a;
    }
    case "EQUIPO":
      return soloListo(accionesEscolar("FOTOGRAFO", r));
    case "LAB":
      return paraListo ? ["LISTO"] : [];
    case "ESCUELA":
      return p === "PARA_ENTREGAR" ? ["ENTREGADO"] : [];
    case "CLIENTE":
      return p === "PARA_ENTREGAR" ? ["RECIBIDO"] : [];
    default:
      return [];
  }
}

/** Lo que puede hacer cada actor con el pedido. */
export function accionesPermitidas(actor: Actor, r: Reglas): Accion[] {
  return r.tipo === "COMUN" ? accionesComun(actor, r) : accionesEscolar(actor, r);
}

/** Las fotos las ve cualquiera menos el anónimo. */
export function veFotos(actor: Actor): boolean {
  return actor !== "ANONIMO";
}

/** Los diseños sólo los ven el administrador, el fotógrafo y el celular del equipo. */
export function veDisenos(actor: Actor): boolean {
  return actor === "ADMIN" || actor === "FOTOGRAFO" || actor === "EQUIPO";
}

/** Un diseño se ve sólo si el actor ve diseños y el diseño va en ese pedido. */
export function puedeVerDiseno(actor: Actor, disenosDelPedido: number[], id: number): boolean {
  return veDisenos(actor) && disenosDelPedido.includes(id);
}

/** «Juan Pérez» -> «Juan P.»; «María José Gómez» -> «María G.»; vacío -> «—»; con «@» -> «Cliente». */
export function nombreAbreviado(nombre: string): string {
  const palabras = nombre.trim().split(/\s+/).filter(Boolean);
  if (palabras.length === 0) return "—";
  // Defensa: a veces se guarda el correo como nombre; nunca debe llegar a quien no tiene sesión.
  if (nombre.includes("@")) return "Cliente";
  if (palabras.length === 1) return palabras[0];
  const ultima = palabras[palabras.length - 1];
  return `${palabras[0]} ${Array.from(ultima)[0].toUpperCase()}.`;
}

/** Último respaldo del nombre del alumno: el del comprador, pero nunca un correo ni un teléfono (vacío si lo es). */
export function nombreDeRespaldoDelAlumno(buyerName: string | null | undefined): string {
  const t = buyerName?.trim() ?? "";
  const limpio = nombreSinContacto(t);
  return t && limpio === "Cliente" && t !== "Cliente" ? "" : t ? limpio : "";
}

/** Qué hace abrir el QR con sesión: sólo la escuela en un pedido escolar. */
export function efectoDeAbrir(actor: Actor, r: Reglas): { registrarEnEscuela: boolean; moverAParaEntregar: boolean } {
  if (actor !== "ESCUELA" || r.tipo === "COMUN") return { registrarEnEscuela: false, moverAParaEntregar: false };
  const vivo = r.paso !== "ENTREGADO" && r.paso !== "CANCELADO";
  return {
    registrarEnEscuela: vivo,
    moverAParaEntregar: vivo && (r.pasoEscolar === "PARA_IMPRIMIR" || r.pasoEscolar === "EN_IMPRENTA"),
  };
}
