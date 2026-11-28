import { NextResponse } from "next/server";
import { prisma } from "@repo/db";
import { getPortalUser } from "@/lib/guards";
import { applyProviderResult } from "@/lib/identidad/aplicar-resultado";
import { normalizeDni } from "@/lib/identidad/dni";
import { leerCodigoDni, nombreLegal } from "@/lib/identidad/propio/codigo-dni";
import { dictaminar, GESTOS, type ControlGesto, type Gesto } from "@/lib/identidad/propio/decision";
import { compararCaras, detectarCaras, leerTexto, numeroEnTexto } from "@/lib/identidad/propio/rekognition";
import { guardarParaRevision } from "@/lib/identidad/propio/revision";
import type { ProviderResult } from "@/lib/identidad/resultado";
import { checkRateLimit } from "@/lib/limite";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_BYTES = 2 * 1024 * 1024;
const TIPOS = new Set(["image/jpeg", "image/png", "image/webp"]);
const INTENTOS = { limit: 5, windowMs: 24 * 60 * 60 * 1000 };

async function imagen(form: FormData, campo: string): Promise<Buffer | null> {
  const f = form.get(campo);
  if (!(f instanceof File) || !TIPOS.has(f.type) || f.size === 0 || f.size > MAX_BYTES) return null;
  return Buffer.from(await f.arrayBuffer());
}

const error = (mensaje: string, status = 400) => NextResponse.json({ error: mensaje }, { status });

/** Recibe la foto del DNI y las de la prueba de vida, controla todo con Rekognition y decide. */
export async function POST(req: Request) {
  const user = await getPortalUser();
  if (!user) return error("Necesitás iniciar sesión", 401);
  if (user.blocked) return error("Tu cuenta está suspendida.", 403);

  const fila = await prisma.identityVerification.findUnique({ where: { userId: user.id } });
  if (!fila || fila.status !== "PENDING" || fila.provider !== "propio" || !fila.providerRef) {
    return error("Empezá la verificación desde «Mi verificación».", 409);
  }
  if (!checkRateLimit({ key: `identidad-propia:${user.id}`, ...INTENTOS }).allowed) {
    return error("Hiciste muchos intentos hoy. Probá de nuevo mañana.", 429);
  }

  const form = await req.formData().catch(() => null);
  if (!form) return error("No llegaron las fotos. Volvé a intentarlo.");
  const dni = await imagen(form, "dni");
  const frente = await imagen(form, "frente");
  const fotosGestos = await Promise.all(GESTOS.map((g) => imagen(form, g)));
  if (!dni || !frente || fotosGestos.some((f) => !f)) {
    return error("Faltan fotos o alguna pesa más de 2 MB. Volvé a hacer la verificación.");
  }

  const datos = leerCodigoDni(form.get("codigo")?.toString());
  const numeroManual = normalizeDni(form.get("numero")?.toString() ?? "");
  const numero = datos?.dni ?? numeroManual;
  if (!numero) return error("Falta el número de DNI.");

  let controles;
  try {
    const [texto, carasDni, carasFrente, similitudDni, gestos] = await Promise.all([
      leerTexto(dni),
      detectarCaras(dni),
      detectarCaras(frente),
      compararCaras(dni, frente),
      Promise.all(
        GESTOS.map(async (gesto, i): Promise<ControlGesto> => {
          const foto = fotosGestos[i] as Buffer;
          const [caras, similitud] = await Promise.all([detectarCaras(foto), compararCaras(frente, foto)]);
          const c = caras[0];
          return {
            gesto: gesto as Gesto,
            caras: caras.length,
            similitud,
            yaw: c?.yaw ?? null,
            ojosAbiertos: c?.ojosAbiertos ?? null,
            confianzaOjos: c?.confianzaOjos ?? null,
          };
        }),
      ),
    ]);
    controles = {
      datos,
      numeroImpreso: numeroEnTexto(numero, texto),
      carasEnDni: carasDni.length,
      carasEnFrente: carasFrente.length,
      similitudDni,
      gestos,
    };
  } catch (err) {
    console.error("[identidad][propio] Rekognition falló", err instanceof Error ? err.message : err);
    return error("No pudimos procesar las fotos en este momento. Probá de nuevo en unos minutos.", 503);
  }

  const dictamen = dictaminar(controles);
  const legalName = datos ? nombreLegal(datos) : undefined;
  const resultado: ProviderResult =
    dictamen.resultado === "aprobada"
      ? { providerRef: fila.providerRef, outcome: "approved", documentNumber: numero, legalName }
      : dictamen.resultado === "rechazada"
        ? { providerRef: fila.providerRef, outcome: "rejected", reason: dictamen.motivo }
        : { providerRef: fila.providerRef, outcome: "review" };

  await applyProviderResult(resultado);
  const final = await prisma.identityVerification.findUnique({
    where: { id: fila.id },
    select: { status: true, rejectionReason: true },
  });

  // Sólo lo que queda en revisión se guarda, para que una persona lo mire.
  if (final?.status === "IN_REVIEW") {
    try {
      await guardarParaRevision(
        fila.id,
        [
          { nombre: "1-dni.jpg", datos: dni, tipo: "image/jpeg" },
          { nombre: "2-frente.jpg", datos: frente, tipo: "image/jpeg" },
          ...GESTOS.map((g, i) => ({ nombre: `3-${g}.jpg`, datos: fotosGestos[i] as Buffer, tipo: "image/jpeg" })),
        ],
        {
          numero,
          leidoDelCodigo: !!datos,
          legalName: legalName ?? null,
          nacimiento: datos?.nacimiento ?? null,
          sexo: datos?.sexo ?? null,
          dudas: dictamen.resultado === "revision" ? dictamen.dudas : [],
          similitudDni: controles.similitudDni,
          numeroImpreso: controles.numeroImpreso,
        },
      );
    } catch (err) {
      console.error("[identidad][propio] no se pudieron guardar las fotos para revisión", err instanceof Error ? err.message : err);
    }
  }

  return NextResponse.json({ estado: final?.status ?? "PENDING", motivo: final?.rejectionReason ?? null });
}
