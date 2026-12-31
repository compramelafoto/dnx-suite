/**
 * Reparto inicial de las consultas abiertas sin dueña (agente de Seguimiento). Se corre UNA vez, a
 * mano. En seco por omisión: muestra la lista y los totales y sólo LEE la base; con `--aplicar`
 * escribe.
 *
 * Uso (desde la raíz del repositorio):
 *   DATABASE_URL_FOTOFFICE=... pnpm --filter fotoffice consultas:reparto <workspaceId> [--aplicar]
 *
 * No se usa DATABASE_URL porque @repo/db puede cargar packages/db/.env, que apunta a otra base.
 */
export {};

const USO = "Uso: consultas:reparto <workspaceId> [--aplicar]";

function salir(mensaje: string): never {
  console.error(mensaje);
  process.exit(1);
}

const args = process.argv.slice(2).filter((a) => a !== "--");
const aplicar = args.includes("--aplicar");
const resto = args.filter((a) => a !== "--aplicar");
const [workspaceId] = resto;
// Un argumento mal escrito corta: no se adivina qué quiso hacer quien lo corre.
if (!workspaceId || resto.length > 1 || workspaceId.startsWith("-")) salir(USO);
const url = process.env.DATABASE_URL_FOTOFFICE?.trim();
if (!url) salir("Falta la variable de entorno DATABASE_URL_FOTOFFICE (base de FOTOFFICE).");
process.env.DATABASE_URL = url;

const { prisma } = await import("@repo/db");
const { aplicarReparto, planDeReparto } = await import("../lib/consultas/reparto-inicial");
const { nombreDePersona } = await import("../lib/consultas/duena");

const MOTIVOS = { CHAT_TOMADO: "tomó el chat", CHAT_ATENDIDO: "atendió el chat", DISPONIBLES: "nadie la atendió" } as const;

try {
  const filas = await planDeReparto(workspaceId, new Date());
  const nombres = new Map<number, string>();
  for (const { duena } of filas) if (duena !== null && !nombres.has(duena)) nombres.set(duena, await nombreDePersona(duena));
  const persona = (duena: number | null) => (duena === null ? "Disponibles" : nombres.get(duena)!);

  console.table(filas.map((f) => ({ Cliente: f.cliente, Persona: persona(f.duena), Motivo: MOTIVOS[f.motivo] })));
  const totales = new Map<string, number>();
  for (const f of filas) totales.set(persona(f.duena), (totales.get(persona(f.duena)) ?? 0) + 1);
  console.log(`Consultas abiertas sin dueña: ${filas.length}`);
  for (const [nombre, cantidad] of totales) console.log(`  ${nombre}: ${cantidad}`);

  if (!aplicar) console.log("En seco: no se escribió nada. Agregá --aplicar para repartir.");
  else {
    const { asignadas } = await aplicarReparto(workspaceId, filas);
    console.log(`Listo: ${asignadas} consultas con dueña.`);
  }
} catch (error) {
  console.error("El reparto falló:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
