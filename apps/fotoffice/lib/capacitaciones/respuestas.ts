import "server-only";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { prisma } from "@repo/db";
import { bucketR2Privado, clienteR2Privado } from "@/lib/ficha/adjuntos-r2";
import { flujoDeArchivo } from "@/lib/carpetas/almacen";
import { etiquetaDeUsuario } from "@/lib/listado/acceso";
import {
  claveDeCorrecciones,
  claveDePractica,
  claveDeRespuestas,
  leerCorrecciones,
  leerEstado,
  leerPractica,
  type Correcciones,
  type EstadoAlumno,
  type Practica,
} from "./practica";

async function texto(clave: string | null): Promise<string | null> {
  if (!clave) return null;
  const flujo = await flujoDeArchivo(clave);
  if (!flujo) return null;
  const partes: Uint8Array[] = [];
  for await (const p of flujo) partes.push(p);
  return Buffer.concat(partes).toString("utf-8");
}

async function escribir(clave: string, datos: unknown): Promise<void> {
  await clienteR2Privado().send(
    new PutObjectCommand({ Bucket: bucketR2Privado(), Key: clave, Body: JSON.stringify(datos), ContentType: "application/json; charset=utf-8" }),
  );
}

export async function practicaDe(workspaceId: string, slug: string): Promise<Practica | null> {
  return leerPractica(await texto(claveDePractica(workspaceId, slug)));
}

export async function estadoDe(workspaceId: string, slug: string, userId: number): Promise<EstadoAlumno> {
  return leerEstado(await texto(claveDeRespuestas(workspaceId, slug, userId)));
}

export async function correccionesDe(workspaceId: string, slug: string, userId: number): Promise<Correcciones> {
  return leerCorrecciones(await texto(claveDeCorrecciones(workspaceId, slug, userId)));
}

export async function guardarEstado(workspaceId: string, slug: string, userId: number, estado: EstadoAlumno): Promise<void> {
  const clave = claveDeRespuestas(workspaceId, slug, userId);
  if (!clave) throw new Error("clave inválida");
  await escribir(clave, estado);
}

export async function guardarCorrecciones(workspaceId: string, slug: string, userId: number, c: Correcciones): Promise<void> {
  const clave = claveDeCorrecciones(workspaceId, slug, userId);
  if (!clave) throw new Error("clave inválida");
  await escribir(clave, c);
}

export type PersonaDelEspacio = { userId: number; nombre: string };

/** Las personas del espacio (son pocas), ordenadas por nombre. */
export async function personasDelEspacio(workspaceId: string): Promise<PersonaDelEspacio[]> {
  const miembros = (await prisma.workspaceMembership.findMany({ where: { workspaceId }, select: { userId: true } })) as { userId: number }[];
  const ids = [...new Set(miembros.map((m) => m.userId))];
  if (ids.length === 0) return [];
  const usuarios = (await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } })) as {
    id: number;
    name: string | null;
    email: string | null;
  }[];
  return usuarios
    .map((u) => ({ userId: u.id, nombre: etiquetaDeUsuario(u) }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" }));
}
