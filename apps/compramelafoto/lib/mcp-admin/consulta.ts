/** Consulta libre sobre la base de sólo lectura. */
export type Consultar = (sql: string) => Promise<unknown>;
