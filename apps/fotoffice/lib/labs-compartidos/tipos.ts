import type { RenglonLista } from "../precios-proveedor/csv";

export type LabDirectorio = {
  id: number;
  nombre: string;
  ciudad: string | null;
  provincia: string | null;
  email: string;
  telefono: string | null;
  logoUrl: string | null;
  duenio: "LAB" | "PLATAFORMA";
  version: number | null;
};

/** Un renglón de la lista compartida: lo de FOTOFFICE sin `proveedor`/`vigencia` (van en la lista) y con el código estable de CLF. */
export type RenglonCompartido = Omit<RenglonLista, "proveedor" | "vigencia"> & { codigo: string };

export type ListaLab = { labId: number; version: number; vigencia: string; renglones: RenglonCompartido[] };

export type DepsClfLabs = { fetch?: typeof fetch; url?: string; secreto?: string };

export type ParUnible = {
  clave: string;
  producto: string;
  candidatos: { codigo: string; producto: string; medida: string | null }[];
};

export type CuerpoPublicar = {
  vigencia: string;
  nombreArchivo: string | null;
  renglones: Omit<RenglonLista, "proveedor" | "vigencia">[];
  uniones?: Record<string, string>;
  confirmarCaida?: boolean;
  cargadaPorUserId: number;
};

export type ResultadoPublicar =
  | { ok: true; version: number }
  | { ok: false; motivo: "LAB_DUENIO" }
  | { ok: false; motivo: "UNIR"; paresPosibles: ParUnible[] }
  | { ok: false; motivo: "CAIDA"; anteriores: number; nuevos: number }
  | { ok: false; motivo: "VERSION" }
  | { ok: false; motivo: "ERROR"; error: string };
