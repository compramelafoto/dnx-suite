import { claveDeEstudiante } from "./padron";

/**
 * Lógica pura de la pantalla «Cuentas»: emparejar nombres escritos a mano con estudiantes del
 * padrón. Se compara por `claveDeEstudiante` (sin tildes ni mayúsculas) sobre «apellido nombre»
 * completo, así no hace falta adivinar dónde termina el apellido.
 */

type EstudianteBasico = { estudianteId: string; apellido: string; nombre: string };

const juntar = (s: string) => s.replace(/,/g, " ").replace(/\s+/g, " ").trim();

/** Clave de un texto libre («Pérez, Juan» o «PEREZ Juan»): se ignoran comas y espacios repetidos. */
const claveDeTexto = (texto: string) => claveDeEstudiante({ apellido: juntar(texto), nombre: "", dni: null });

/** Clave de un estudiante del padrón, sin DNI (el texto escrito a mano no lo trae). */
const claveDePadron = (e: EstudianteBasico) =>
  claveDeEstudiante({ apellido: juntar(`${e.apellido} ${e.nombre}`), nombre: "", dni: null });

/** Id del único estudiante que coincide con el nombre; `null` si no hay ninguno o hay más de uno. */
function buscarUnico(texto: string, estudiantes: EstudianteBasico[]): string | null {
  const clave = claveDeTexto(texto);
  const coinciden = estudiantes.filter((e) => claveDePadron(e) === clave);
  return coinciden.length === 1 ? coinciden[0].estudianteId : null;
}

/**
 * Lee renglones «Apellido Nombre⇥correo». Devuelve los correos a asignar y los renglones que no
 * se pudieron emparejar (sin correo, sin coincidencia o ambiguos). Si un estudiante aparece dos
 * veces gana el último renglón.
 */
export function leerCorreosPegados(
  texto: string,
  estudiantes: EstudianteBasico[],
): { asignaciones: Array<{ estudianteId: string; email: string }>; noEncontrados: string[] } {
  const porEstudiante = new Map<string, string>();
  const noEncontrados: string[] = [];
  for (const crudo of texto.split(/\r?\n/)) {
    const renglon = crudo.trim();
    if (!renglon) continue;
    const celdas = renglon.split("\t").map((c) => c.trim()).filter(Boolean);
    const email = celdas.length > 1 ? celdas[celdas.length - 1] : "";
    const nombre = celdas.slice(0, -1).join(" ");
    const id = email.includes("@") ? buscarUnico(nombre, estudiantes) : null;
    if (!id) {
      // Se avisa el nombre tal como se pegó (o el renglón entero si no traía correo).
      noEncontrados.push(email.includes("@") ? nombre : renglon);
      continue;
    }
    porEstudiante.set(id, email);
  }
  return { asignaciones: [...porEstudiante].map(([estudianteId, email]) => ({ estudianteId, email })), noEncontrados };
}

/** Estudiante que la solicitud probablemente quiere decir, a partir de «Apellido, Nombre». */
export function preseleccionarEstudiante(nombreDeclarado: string, libres: EstudianteBasico[]): string | null {
  return buscarUnico(nombreDeclarado, libres);
}
