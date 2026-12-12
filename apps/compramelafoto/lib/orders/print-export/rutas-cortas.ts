/**
 * Nombres cortos para las carpetas y archivos del ZIP de impresión.
 *
 * Por qué: Windows no descomprime rutas de más de 260 caracteres contando desde la unidad
 * ("C:\Users\Maria Fernanda\Downloads\Impresiones 2026-11-06\…"). Con la ruta vieja
 * (`Pedido-Album-003888 - Maria Fernanda Gonzalez/Foto individual con la seño/BRILLO/15x21 cm/
 * 2 Copias - 15x21 cm - DSC_20261012_….jpg`) el Explorador daba error a mitad del ZIP.
 *
 * Reglas: el tamaño sin "cm", el acabado sólo si el fotógrafo lo cargó, el producto sólo si no es
 * el genérico, el cliente como "número + nombre recortado", y la copia como "(2 COPIAS) 15x21 CM - nombre":
 * la cantidad nunca se abrevia, lo que se recorta es el nombre de la foto.
 * Además, `ajustarRuta` pone un tope final a cualquier ruta que entre al ZIP.
 */

import path from "path";
import { safeFilename } from "@/lib/safe-filename";
import { esGenerico } from "./export-product-name";

/** Largo máximo de una ruta dentro del ZIP: deja ~140 caracteres para la carpeta donde se descomprime. */
export const LARGO_MAXIMO_RUTA = 120;

/** Recorta sin dejar espacios, puntos ni guiones al final (Windows no acepta carpetas que terminan en punto). */
export function recortar(texto: string, max: number): string {
  return texto.slice(0, max).replace(/[\s.\-_]+$/, "");
}

function limpio(texto: string | null | undefined): string {
  return safeFilename(String(texto ?? ""), "").trim();
}

/** "15x21 cm" → "15x21"; "10 x 15" → "10x15". */
export function tamanoCorto(size: string | null | undefined): string {
  return limpio(size)
    .replace(/\s*cm\.?$/i, "")
    .replace(/\s*x\s*/gi, "x")
    .trim();
}

/** "BRILLO" → "Brillo". Vacío si el fotógrafo no cargó el acabado: no se inventa "Brillo". */
export function acabadoCorto(finish: string | null | undefined): string {
  const a = limpio(finish);
  return a ? a.charAt(0).toUpperCase() + a.slice(1).toLowerCase() : "";
}

/** Carpeta de un tamaño: "15x21 Mate", "10x15 Brillo Polaroid", "13x18". */
export function carpetaDeImpresion(i: { tamano: string; acabado: string; producto: string }): string {
  const producto = esGenerico(i.producto) ? "" : recortar(i.producto, 24);
  const partes = [i.tamano, i.acabado, producto].filter(Boolean);
  return recortar(partes.join(" "), 40) || "Copias";
}

/** Carpeta del pedido: "3888 Maria Fernanda Gonzal". */
export function carpetaDePedido(codigo: string, cliente: string | null | undefined, max = 24): string {
  const nombre = recortar(limpio(cliente), max);
  return nombre ? `${codigo} ${nombre}` : codigo;
}

/** "(1 COPIA)", "(3 COPIAS)": la cantidad escrita entera, nunca "3x" (es lo que más mira el laboratorio). */
export function cantidadDeCopias(copias: number): string {
  const n = Math.max(1, Math.trunc(Number(copias) || 0));
  return `(${n} ${n === 1 ? "COPIA" : "COPIAS"})`;
}

/** "13x18" → "13x18 CM". Un tamaño que no es una medida ("Carnet") queda tal cual. */
export function tamanoParaArchivo(tamano: string | null | undefined): string {
  const t = tamanoCorto(tamano);
  return /^\d+([.,]\d+)?x\d+([.,]\d+)?$/i.test(t) ? `${t} CM` : t;
}

/** «(2 COPIAS) 15x21 CM Mate - »: lo que `ajustarRuta` no puede recortar. */
const CABEZA_DE_COPIA = /\(\d+ COPIAS?\)[^/]*? - /;

/** Largo del nombre de la foto dentro del archivo: se recorta acá, nunca en la cantidad de copias. */
export const LARGO_NOMBRE_FOTO = 16;

/**
 * Archivo de una copia: "(2 COPIAS) 13x18 CM - DSC_2026101.jpg". La cantidad y el tamaño van
 * primero y completos; lo que se acorta es el nombre de la foto.
 */
export function nombreDeCopia(copias: number, original: string, tamano?: string | null): string {
  const ext = path.extname(original) || ".jpg";
  const base = recortar(limpio(path.basename(original, ext)), LARGO_NOMBRE_FOTO) || "foto";
  const cabeza = [cantidadDeCopias(copias), tamanoParaArchivo(tamano)].filter(Boolean).join(" ");
  return `${cabeza} - ${base}${ext.toLowerCase()}`;
}

/** Lo que dice la carpeta además del tamaño: "Mate", "Brillo Polaroids". */
export function detalleDeImpresion(i: { acabado: string; producto: string }): string {
  const producto = esGenerico(i.producto) ? "" : recortar(i.producto, 24);
  return [i.acabado, producto].filter(Boolean).join(" ");
}

/**
 * Tope final para cualquier ruta del ZIP: si se pasa de largo recorta el nombre del archivo
 * (nunca la extensión) y, si dos archivos terminan con el mismo nombre, numera el segundo.
 */
export function ajustarRuta(zipPath: string, usadas: Set<string>, max = LARGO_MAXIMO_RUTA): string {
  const carpeta = path.posix.dirname(zipPath);
  const prefijo = carpeta === "." ? "" : `${carpeta}/`;
  const ext = path.posix.extname(zipPath);
  const base = path.posix.basename(zipPath, ext);
  // La cantidad de copias y el tamaño («… (2 COPIAS) 15x21 CM Mate - ») no se recortan nunca: si
  // no entra, la ruta queda un poco más larga, pero el laboratorio no imprime una cantidad equivocada.
  const cabeza = CABEZA_DE_COPIA.exec(base);
  const minimo = cabeza ? cabeza.index + cabeza[0].length + 4 : 8;
  const armar = (sufijo: string) => {
    const lugar = Math.max(minimo, max - prefijo.length - ext.length - sufijo.length);
    return `${prefijo}${recortar(base, lugar)}${sufijo}${ext}`;
  };
  let ruta = armar("");
  for (let n = 2; usadas.has(ruta.toLowerCase()); n++) ruta = armar(` (${n})`);
  usadas.add(ruta.toLowerCase());
  return ruta;
}
