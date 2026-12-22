/**
 * Borra todas las claves y falla si alguna no se pudo borrar.
 *
 * Intenta todas aunque una falle. Sirve cuando después se va a olvidar la clave de la base:
 * si el error se ignora, el archivo queda en el almacenamiento y ya nadie sabe que existe.
 * Pedir el borrado de una clave que no existe no es un error, así que reintentar es seguro.
 */
export async function deleteKeysOrThrow(
  keys: readonly string[],
  deleteKey: (key: string) => Promise<void>
): Promise<void> {
  const results = await Promise.allSettled(keys.map((key) => deleteKey(key)));
  const failed = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
  if (failed.length === 0) return;
  const reason: unknown = failed[0]!.reason;
  throw new Error(
    `No se borraron ${failed.length} de ${keys.length} archivos: ${
      reason instanceof Error ? reason.message : String(reason)
    }`
  );
}
