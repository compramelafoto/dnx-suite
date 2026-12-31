/**
 * Celular del equipo: vínculos (códigos de un solo uso y claves de celular) sin Prisma ni
 * `server-only`, con la base inyectada para poder probarla. `servicio.ts` la conecta con la base real.
 */
import { hashDeToken, nuevoTokenDeLote } from "@/lib/print-batches/codigos";
import { tokenConFormatoValido } from "@/lib/print-batches/puerta-del-lab";
import { DURACION_VINCULO_DIAS, MAX_CELULARES, VIDA_CODIGO_MIN, nombreDelCelular, tocaActualizarUso, vinculoVigente } from "./reglas";

export type FilaDispositivo = {
  id: number;
  fotografoId: number;
  nombre: string;
  codigoHash: string | null;
  codigoVenceAt: Date | null;
  tokenHash: string | null;
  vinculadoAt: Date | null;
  venceAt: Date | null;
  ultimoUsoAt: Date | null;
  bajaAt: Date | null;
  createdAt: Date;
};

export type EstadoDelCelular = "ESPERANDO" | "VINCULADO" | "VENCIDO" | "BAJA";

/** Lo mínimo que se necesita de la base. */
export type DbDeEquipo = {
  /** Celulares no dados de baja que siguen valiendo: código sin usar y sin vencer, o vínculo sin vencer. */
  contarVigentes(fotografoId: number, ahora: Date): Promise<number>;
  crear(d: { fotografoId: number; nombre: string; codigoHash: string; codigoVenceAt: Date }): Promise<{ id: number }>;
  /**
   * Un solo `updateMany` condicional: `codigoHash`, `codigoVenceAt > ahora`, `tokenHash: null`, `bajaAt: null`;
   * pone `tokenHash`, `vinculadoAt`, `venceAt` y borra `codigoHash`. Devuelve cuántas filas cambió.
   */
  canjear(d: { codigoHash: string; ahora: Date; tokenHash: string; venceAt: Date }): Promise<number>;
  porTokenHash(tokenHash: string): Promise<FilaDispositivo | null>;
  nombreDelFotografo(fotografoId: number): Promise<string>;
  tocarUso(id: number, ahora: Date): Promise<void>;
  listar(fotografoId: number): Promise<FilaDispositivo[]>;
  porId(fotografoId: number, id: number): Promise<FilaDispositivo | null>;
  /** Marca `bajaAt` sólo si es del fotógrafo y no estaba dada de baja; true si cambió algo. */
  darDeBaja(fotografoId: number, id: number, ahora: Date): Promise<boolean>;
};

const MIN_MS = 60 * 1000;
const DIA_MS = 24 * 60 * MIN_MS;
const ERROR_CANJE = "El código ya se usó o venció." as const;

function estadoDe(f: FilaDispositivo, ahora: Date): "ESPERANDO" | "VINCULADO" | "VENCIDO" | "BAJA" | null {
  if (f.bajaAt) return "BAJA";
  if (f.tokenHash === null) {
    // Código sin canjear: esperando mientras valga; vencido (y no se lista) después.
    return f.codigoVenceAt && f.codigoVenceAt.getTime() > ahora.getTime() ? "ESPERANDO" : "VENCIDO";
  }
  return vinculoVigente(f, ahora) ? "VINCULADO" : "VENCIDO";
}

export function crearServicioDeEquipo(db: DbDeEquipo, reloj: () => Date = () => new Date()) {
  return {
    async crearCodigo(
      fotografoId: number,
      nombreCrudo: unknown,
    ): Promise<{ ok: true; id: number; codigo: string; venceAt: Date } | { ok: false; error: string }> {
      const nombre = nombreDelCelular(nombreCrudo);
      if (!nombre) return { ok: false, error: "Poné un nombre (hasta 40 letras)." };
      const ahora = reloj();
      if ((await db.contarVigentes(fotografoId, ahora)) >= MAX_CELULARES) {
        return { ok: false, error: `Ya tenés ${MAX_CELULARES} celulares vinculados: dá de baja alguno.` };
      }
      const { token, hash } = nuevoTokenDeLote();
      const venceAt = new Date(ahora.getTime() + VIDA_CODIGO_MIN * MIN_MS);
      const { id } = await db.crear({ fotografoId, nombre, codigoHash: hash, codigoVenceAt: venceAt });
      return { ok: true, id, codigo: token, venceAt };
    },

    async canjearCodigo(
      codigo: string,
      ahora: Date = reloj(),
    ): Promise<
      | { ok: true; token: string; dispositivo: { id: number; nombre: string; fotografo: string; venceAt: Date } }
      | { ok: false; error: typeof ERROR_CANJE }
    > {
      if (!tokenConFormatoValido(codigo)) return { ok: false, error: ERROR_CANJE };
      const { token, hash: tokenHash } = nuevoTokenDeLote();
      const venceAt = new Date(ahora.getTime() + DURACION_VINCULO_DIAS * DIA_MS);
      const cambiadas = await db.canjear({ codigoHash: hashDeToken(codigo), ahora, tokenHash, venceAt });
      if (cambiadas === 0) return { ok: false, error: ERROR_CANJE };
      const fila = await db.porTokenHash(tokenHash);
      if (!fila) return { ok: false, error: ERROR_CANJE };
      const fotografo = await db.nombreDelFotografo(fila.fotografoId);
      return { ok: true, token, dispositivo: { id: fila.id, nombre: fila.nombre, fotografo, venceAt } };
    },

    async dispositivoDelToken(
      token: string | undefined,
      ahora: Date = reloj(),
    ): Promise<{ id: number; fotografoId: number; nombre: string } | null> {
      if (!tokenConFormatoValido(token)) return null;
      const fila = await db.porTokenHash(hashDeToken(token));
      if (!fila || !vinculoVigente(fila, ahora)) return null;
      if (tocaActualizarUso(fila.ultimoUsoAt, ahora)) {
        try {
          await db.tocarUso(fila.id, ahora);
        } catch (e) {
          // Anotar el último uso es accesorio: si falla, el pedido no se corta.
          console.warn("[equipo] no pude actualizar ultimoUsoAt", e);
        }
      }
      return { id: fila.id, fotografoId: fila.fotografoId, nombre: fila.nombre };
    },

    async celularesDe(
      fotografoId: number,
      ahora: Date = reloj(),
    ): Promise<
      Array<{ id: number; nombre: string; estado: EstadoDelCelular; vinculadoAt: Date | null; venceAt: Date | null; ultimoUsoAt: Date | null }>
    > {
      const filas = await db.listar(fotografoId);
      return filas.flatMap((f) => {
        const estado = estadoDe(f, ahora);
        // Un código que venció sin usarse no se lista.
        if (estado === null || (estado === "VENCIDO" && f.tokenHash === null)) return [];
        return [{ id: f.id, nombre: f.nombre, estado, vinculadoAt: f.vinculadoAt, venceAt: f.venceAt, ultimoUsoAt: f.ultimoUsoAt }];
      });
    },

    async darDeBaja(fotografoId: number, id: number): Promise<boolean> {
      return db.darDeBaja(fotografoId, id, reloj());
    },

    async estadoDelCodigo(
      fotografoId: number,
      id: number,
      ahora: Date = reloj(),
    ): Promise<"ESPERANDO" | "VINCULADO" | "VENCIDO" | null> {
      const fila = await db.porId(fotografoId, id);
      if (!fila) return null;
      const e = estadoDe(fila, ahora);
      return e === "BAJA" || e === null ? null : e;
    },
  };
}
