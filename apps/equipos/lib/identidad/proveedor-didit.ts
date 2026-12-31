import { createHmac, timingSafeEqual } from "node:crypto";
import type { IdentityProvider, WebhookIgnorado } from "./proveedor";
import type { ProviderResult } from "./resultado";

/**
 * Didit (https://docs.didit.me): DNI frente y dorso, selfie con prueba de vida y consulta al
 * RENAPER. El flujo (qué pasos y en qué orden) se arma en la consola de Didit como «workflow»;
 * acá sólo se abre la sesión y se lee el resultado firmado que Didit manda al webhook.
 * No se guarda ninguna imagen: sólo el resultado, el DNI (como hash) y el nombre.
 */

const API = "https://verification.didit.me/v3";
/** Didit firma con la hora; se rechaza un aviso de más de 5 minutos (evita que lo reenvíen). */
const TOLERANCIA_SEGUNDOS = 300;

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

/** JSON con las claves ordenadas y sin espacios: es lo que Didit firma en `X-Signature-V2`. */
export function jsonCanonico(valor: Json): string {
  const ordenar = (v: Json): Json => {
    if (Array.isArray(v)) return v.map(ordenar);
    if (v && typeof v === "object") {
      return Object.fromEntries(
        Object.keys(v)
          .sort()
          .map((k) => [k, ordenar(v[k] as Json)]),
      );
    }
    return v;
  };
  return JSON.stringify(ordenar(valor));
}

function hmac(texto: string | Buffer, secreto: string): string {
  return createHmac("sha256", secreto).update(texto).digest("hex");
}

function iguales(a: string, b: string | null): boolean {
  if (!b) return false;
  const x = Buffer.from(a, "utf8");
  const y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Comprueba la firma de Didit. Acepta la firma recomendada (V2, sobre el JSON ordenado) o la
 * firma sobre el cuerpo crudo, y sus versiones «Previous» durante un cambio de secreto.
 * Nunca acepta la firma «Simple», que no cubre el resultado.
 */
export function firmaDiditValida(params: {
  cuerpo: string;
  headers: Headers;
  secreto: string;
  ahoraSegundos?: number;
}): boolean {
  const ts = Number(params.headers.get("x-timestamp"));
  const ahora = params.ahoraSegundos ?? Math.floor(Date.now() / 1000);
  if (!Number.isFinite(ts) || Math.abs(ahora - ts) > TOLERANCIA_SEGUNDOS) return false;

  let canonico: string | null = null;
  try {
    canonico = jsonCanonico(JSON.parse(params.cuerpo) as Json);
  } catch {
    return false;
  }
  const v2 = hmac(canonico, params.secreto);
  const crudo = hmac(params.cuerpo, params.secreto);
  const h = (n: string) => params.headers.get(n);
  return (
    iguales(v2, h("x-signature-v2")) ||
    iguales(v2, h("x-signature-v2-previous")) ||
    iguales(crudo, h("x-signature")) ||
    iguales(crudo, h("x-signature-previous"))
  );
}

type Objeto = Record<string, unknown>;
const obj = (v: unknown): Objeto | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Objeto) : null);
const lista = (v: unknown): Objeto[] => (Array.isArray(v) ? v.map(obj).filter((x): x is Objeto => !!x) : []);
const texto = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/** Lo que vale para el perfil: primero lo que devolvió el RENAPER, si no, lo leído del DNI. */
function datosDelDocumento(decision: Objeto | null): { documentNumber?: string; legalName?: string } {
  for (const db of lista(decision?.database_validations)) {
    for (const v of lista(db.validations)) {
      const fuente = obj(v.source_data);
      const numero = texto(fuente?.identification_number);
      const nombre =
        texto([texto(fuente?.first_name), texto(fuente?.last_name)].filter(Boolean).join(" ")) ??
        texto(fuente?.full_name);
      if (numero && nombre) return { documentNumber: numero, legalName: nombre };
    }
  }
  const doc = lista(decision?.id_verifications)[0];
  const nombre =
    texto([texto(doc?.first_name), texto(doc?.last_name)].filter(Boolean).join(" ")) ?? texto(doc?.full_name);
  return { documentNumber: texto(doc?.document_number), legalName: nombre };
}

/** Traduce el aviso de Didit al resultado del portal. Los estados intermedios no cambian nada. */
export function leerAvisoDidit(cuerpo: Objeto): ProviderResult | WebhookIgnorado {
  const sessionId = texto(cuerpo.session_id);
  const estado = texto(cuerpo.status);
  if (!sessionId || !estado) return { ignorado: "sin sesión o estado" };
  if (cuerpo.environment === "sandbox" && process.env.VERCEL_ENV === "production") {
    return { ignorado: "aviso de prueba en producción" };
  }

  const decision = obj(cuerpo.decision);
  switch (estado.toLowerCase()) {
    case "approved":
      return { providerRef: sessionId, outcome: "approved", ...datosDelDocumento(decision) };
    case "in review":
      return { providerRef: sessionId, outcome: "review" };
    case "declined":
      return { providerRef: sessionId, outcome: "rejected", reason: "PROVEEDOR_RECHAZO" };
    case "abandoned":
    case "expired":
      return { providerRef: sessionId, outcome: "rejected", reason: "VERIFICACION_INCOMPLETA" };
    default:
      return { ignorado: `estado ${estado}` };
  }
}

export class DiditProvider implements IdentityProvider {
  name = "didit";

  constructor(
    private readonly cfg = {
      apiKey: process.env.DIDIT_API_KEY?.trim() ?? "",
      workflowId: process.env.DIDIT_WORKFLOW_ID?.trim() ?? "",
      secreto: process.env.DIDIT_WEBHOOK_SECRET?.trim() ?? "",
      appUrl: (process.env.APP_URL?.trim() || "http://localhost:3020").replace(/\/$/, ""),
    },
  ) {
    if (!cfg.apiKey || !cfg.workflowId || !cfg.secreto) {
      throw new Error("Didit no está configurado (DIDIT_API_KEY, DIDIT_WORKFLOW_ID, DIDIT_WEBHOOK_SECRET).");
    }
  }

  async startSession(input: { userId: number; returnUrl: string }) {
    const res = await fetch(`${API}/session/`, {
      method: "POST",
      headers: { "x-api-key": this.cfg.apiKey, "content-type": "application/json" },
      body: JSON.stringify({
        workflow_id: this.cfg.workflowId,
        vendor_data: String(input.userId),
        callback: `${this.cfg.appUrl}${input.returnUrl}`,
        language: "es",
      }),
    });
    const data = obj(await res.json().catch(() => null));
    const url = texto(data?.url);
    const sessionId = texto(data?.session_id);
    if (!res.ok || !url || !sessionId) {
      throw new Error(`Didit no abrió la sesión (HTTP ${res.status}).`);
    }
    return { redirectUrl: url, providerRef: sessionId };
  }

  async parseWebhook(rawBody: string, headers: Headers): Promise<ProviderResult | WebhookIgnorado | null> {
    if (!firmaDiditValida({ cuerpo: rawBody, headers, secreto: this.cfg.secreto })) return null;
    const cuerpo = obj(JSON.parse(rawBody));
    if (!cuerpo) return null;
    return leerAvisoDidit(cuerpo);
  }
}
