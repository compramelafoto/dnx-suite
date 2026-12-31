/**
 * Corre `worker` sobre `items` con a lo sumo `concurrency` en paralelo.
 * Si `shouldStop` da verdadero, no empieza elementos nuevos (los que ya empezaron terminan).
 */
export async function forEachConcurrent<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
  shouldStop: () => boolean = () => false
): Promise<void> {
  let next = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length && !shouldStop()) {
      const item = items[next++]!;
      await worker(item);
    }
  });
  await Promise.all(runners);
}
