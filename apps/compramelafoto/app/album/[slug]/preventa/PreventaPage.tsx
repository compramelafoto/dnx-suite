"use client";

import { useState, useEffect, useRef } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import dynamic from "next/dynamic";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import PreventaTermsAccordion from "@/components/preventa/PreventaTermsAccordion";
import PreventaSchoolStudentSection from "@/components/preventa/PreventaSchoolStudentSection";
import {
  getPreventaRequirements,
  getPublicStudentIdentificationPlan,
  isSchoolAlbum,
} from "@/lib/preventa-canjeable/preventa-mode";
import { AlbumTestModeClientBanner } from "@/components/album/AlbumTestModeNotice";
import {
  getSchoolReferralForAlbum,
  parseSchoolReferralRefParam,
  saveSchoolReferralForAlbumIfMissing,
} from "@/lib/school-organizer-referral-client";
import EmailConfirmationHint, {
  EMAIL_EMPTY_PLACEHOLDER_COPY,
} from "@/components/checkout/EmailConfirmationHint";
import { getCheckoutEmailValidationError } from "@/lib/email-validation";
import { packSavingsArs } from "@/lib/preventa-canjeable/pack-savings";
import { splitPackDescription } from "@/lib/preventa-canjeable/pack-list-price";
import { textosDeCompra } from "@/lib/preventa-canjeable/textos-de-compra";

/** El visor 3D trae three.js: se carga recién cuando la familia toca «Ver en 3D». */
const VistaDemoPlantilla3D = dynamic(() => import("@/components/design-v2/VistaDemoPlantilla3D"), { ssr: false });

type PackBenefitLine = { line: string };

type Pack = {
  id: number;
  name: string;
  description: string | null;
  coverImageUrl?: string | null;
  /** Pack destacado del álbum: lleva el cartel "Recomendado". */
  isRecommended?: boolean;
  price: number;
  /** Precio de lista final, para mostrarlo tachado. null si el pack no tiene descuento. */
  listPriceArs?: number | null;
  discountPercent?: number | null;
  validFrom: string | null;
  validUntil: string | null;
  redemptionDeadlineAt: string | null;
  benefits: PackBenefitLine[];
  /** El pack lleva un diseño (librito, carpeta…) que se puede ver en 3D con fotos de ejemplo. */
  hasDesignPreview?: boolean;
};

type SchoolCourse = { id: number; name: string; division: string | null };

/** Error que devolvió el servidor al armar el pedido: su texto se le muestra a la familia. */
class PreventaOrderError extends Error {}

type Catalog = {
  album: {
    id: number;
    title: string;
    publicSlug: string;
    schoolId: number | null;
    preCompraCloseAt: string | null;
    requireClientApproval: boolean;
    photographer: { id: number; name: string | null; logoUrl: string | null } | null;
    lab: { id: number; name: string | null; logoUrl: string | null } | null;
    isSchool?: boolean;
    studentIdentificationMode?: string | null;
    allowManualStudentFallback?: boolean;
    /** true solo si el dueño autenticado previsualiza un álbum `isTest` */
    isTestPreview?: boolean;
    /** Demo grabable: la vista de prueba usa el pago simulado y se ve como la de una familia. */
    demoPresentacion?: boolean;
    /** Ya hay fotos en el álbum: se venden los packs vigentes que no cierran al subir fotos. */
    fotosPublicadas?: boolean;
    school?: { id: number; name: string; logoUrl?: string | null; courses: SchoolCourse[] } | null;
  };
  packs: Pack[];
  extrasHint?: {
    digitalExtraFromArs: number | null;
    printExtraFromArs: number | null;
  };
};

function formatDateBuyUntil(iso: string | null): string {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleDateString("es-AR", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  } catch {
    return "";
  }
}

function redemptionLabelForSelection(packs: Pack[], quantities: Record<number, number>): string | null {
  const selected = packs.filter((p) => (quantities[p.id] ?? 0) > 0);
  const dates = selected.map((p) => p.redemptionDeadlineAt).filter(Boolean) as string[];
  if (dates.length === 0) return null;
  const minTs = Math.min(...dates.map((d) => new Date(d).getTime()));
  return formatDateBuyUntil(new Date(minTs).toISOString());
}

function singleSharedRedemption(packs: Pack[]): string | null {
  const dates = packs.map((p) => p.redemptionDeadlineAt).filter(Boolean) as string[];
  if (dates.length === 0) return null;
  const uniq = new Set(dates.map((d) => new Date(d).getTime()));
  if (uniq.size !== 1) return null;
  return formatDateBuyUntil(new Date([...uniq][0]).toISOString());
}

function sharedPackCloseAt(packs: Pack[]): string | null {
  const dates = packs.map((p) => p.validUntil).filter(Boolean) as string[];
  if (dates.length === 0) return null;
  const uniq = new Set(dates.map((d) => new Date(d).getTime()));
  if (uniq.size !== 1) return null;
  return new Date([...uniq][0]).toISOString();
}

function hasAnyPackCloseAt(packs: Pack[]): boolean {
  return packs.some((p) => p.validUntil != null);
}

/** Contenedor principal: min-w-0 evita que flex/grid encoja el contenido a columnas ridículas. */
const PAGE_SHELL = "w-full min-w-0 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8";

function packGridClassName(packCount: number): string {
  if (packCount <= 1) {
    return "grid grid-cols-1 gap-6 lg:gap-8 w-full justify-items-stretch";
  }
  if (packCount === 2) {
    return "grid grid-cols-1 md:grid-cols-2 gap-6 lg:gap-8 w-full max-w-6xl mx-auto";
  }
  return "grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6 lg:gap-8 w-full";
}

function packCardMaxWidthClass(packCount: number): string {
  if (packCount <= 1) return "w-full min-w-0 max-w-4xl mx-auto";
  return "w-full min-w-0";
}

type PreventaPageProps = {
  /** Desde la página del álbum cuando el dueño ve un proyecto TEST */
  testClientPreview?: boolean;
};

export default function PreventaPage({ testClientPreview = false }: PreventaPageProps) {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const slug = String(params?.slug ?? "");
  const formRef = useRef<HTMLFormElement>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** La preventa cerró (venció la fecha máxima o ya hay fotos): se muestra el camino a la galería. */
  const [cerrada, setCerrada] = useState<{
    motivo: "fotos" | "fecha";
    albumTitle: string | null;
    galeriaUrl: string | null;
  } | null>(null);
  const [buyerEmail, setBuyerEmail] = useState("");
  const [buyerName, setBuyerName] = useState("");
  const [buyerPhone, setBuyerPhone] = useState("");
  const [schoolCourseId, setSchoolCourseId] = useState<number | null>(null);
  /** Curso escrito a mano: sólo cuando la escuela no tiene cursos cargados. */
  const [studentCourseText, setStudentCourseText] = useState("");
  const [studentFirstName, setStudentFirstName] = useState("");
  const [studentLastName, setStudentLastName] = useState("");
  const [quantities, setQuantities] = useState<Record<number, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const submitAttemptKeyRef = useRef<string | null>(null);
  /** Padrón escolar (identificación nueva); null hasta elegir o cargar manual. */
  const [albumRosterEntryId, setAlbumRosterEntryId] = useState<number | null>(null);
  const [organizerReferralSchoolId, setOrganizerReferralSchoolId] = useState<number | null>(null);
  const [highlightPackId, setHighlightPackId] = useState<number | null>(null);
  /** El pack cuyo diseño se está mirando en 3D. */
  const [pack3d, setPack3d] = useState<{ id: number; name: string } | null>(null);
  const packFromUrlAppliedRef = useRef(false);

  useEffect(() => {
    if (!slug) return;
    fetch(`/api/public/album/${encodeURIComponent(slug)}/precompra`, {
      cache: "no-store",
      credentials: "include",
    })
      .then(async (r) => {
        const data = await r.json().catch(() => ({}));
        if (!r.ok) {
          if (data?.preventaCerrada === true) {
            setCerrada({
              motivo: data.motivo === "fotos" ? "fotos" : "fecha",
              albumTitle: typeof data.albumTitle === "string" ? data.albumTitle : null,
              galeriaUrl: typeof data.galeriaUrl === "string" ? data.galeriaUrl : null,
            });
            return null;
          }
          throw new Error(typeof data?.error === "string" ? data.error : "No disponible");
        }
        return data as Catalog;
      })
      .then((data: Catalog | null) => {
        if (!data) return;
        if (!data.extrasHint) {
          data.extrasHint = { digitalExtraFromArs: null, printExtraFromArs: null };
        }
        if (!data.packs?.[0]?.benefits) {
          data.packs = data.packs.map((p) => ({ ...p, benefits: p.benefits ?? [] }));
        }
        setCatalog(data);
      })
      .catch(() => setError("No se pudo cargar esta preventa o ya cerró."))
      .finally(() => setLoading(false));
  }, [slug]);

  useEffect(() => {
    setAlbumRosterEntryId(null);
  }, [slug, catalog?.album.id]);

  useEffect(() => {
    if (!catalog?.album?.id) return;
    const albumId = catalog.album.id;
    const albumSchoolId = catalog.album.schoolId ?? null;
    const refParam = searchParams.get("ref");
    const referralSchoolId = parseSchoolReferralRefParam(refParam);

    if (
      referralSchoolId != null &&
      albumSchoolId != null &&
      referralSchoolId === albumSchoolId
    ) {
      const saved = saveSchoolReferralForAlbumIfMissing({
        albumId,
        schoolId: referralSchoolId,
      });
      setOrganizerReferralSchoolId(saved.schoolId);
      return;
    }

    const persisted = getSchoolReferralForAlbum(albumId);
    if (persisted && persisted.albumId === albumId) {
      setOrganizerReferralSchoolId(persisted.schoolId);
      return;
    }
    setOrganizerReferralSchoolId(null);
  }, [catalog?.album?.id, catalog?.album?.schoolId, searchParams]);

  useEffect(() => {
    if (!catalog?.packs?.length || packFromUrlAppliedRef.current) return;
    const raw = searchParams.get("pack");
    if (!raw) return;
    const packId = Number(raw);
    if (!Number.isInteger(packId) || packId <= 0) return;
    if (!catalog.packs.some((p) => p.id === packId)) return;

    packFromUrlAppliedRef.current = true;
    setQuantities((prev) => ({ ...prev, [packId]: Math.max(1, prev[packId] ?? 0) }));
    setHighlightPackId(packId);

    const scrollTimer = window.setTimeout(() => {
      document.getElementById(`preventa-pack-${packId}`)?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }, 120);

    const clearHighlightTimer = window.setTimeout(() => setHighlightPackId(null), 4500);

    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearHighlightTimer);
    };
  }, [catalog, searchParams]);

  const handleQuantity = (packId: number, delta: number) => {
    setQuantities((prev) => {
      const current = prev[packId] ?? 0;
      const next = Math.max(0, current + delta);
      return { ...prev, [packId]: next };
    });
  };

  // Regla única: SCHOOL cuando album.schoolId != null
  const isSchool = isSchoolAlbum(catalog?.album ?? null);
  const preventaReqs = getPreventaRequirements(catalog?.album ?? null);
  const identPlan = getPublicStudentIdentificationPlan(catalog?.album ?? null);
  const courses = catalog?.album?.school?.courses ?? [];

  const getSubmitAttemptKey = () => {
    if (submitAttemptKeyRef.current) return submitAttemptKeyRef.current;
    const generated =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `preventa-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    submitAttemptKeyRef.current = `preventa-order:${slug}:${generated}`;
    return submitAttemptKeyRef.current;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    if (!catalog || !buyerEmail.trim()) {
      setSubmitting(false);
      return;
    }
    const pagoSimulado = Boolean(catalog.album.demoPresentacion);
    if (Boolean(testClientPreview || catalog.album.isTestPreview) && !pagoSimulado) {
      setError("Este proyecto está en modo prueba. No se pueden generar pedidos reales.");
      setSubmitting(false);
      return;
    }
    const normalizedEmail = buyerEmail.trim();
    if (!buyerName.trim()) {
      setError(
        preventaReqs.requiresSchoolData
          ? "Necesitamos el nombre del adulto responsable."
          : "Necesitamos tu nombre y apellido."
      );
      setSubmitting(false);
      return;
    }
    if (!buyerPhone.trim()) {
      setError(
        preventaReqs.requiresSchoolData
          ? "Necesitamos un teléfono del adulto responsable."
          : "Necesitamos un teléfono de contacto."
      );
      setSubmitting(false);
      return;
    }
    const emailError = getCheckoutEmailValidationError(buyerEmail);
    if (emailError) {
      setError(emailError);
      setSubmitting(false);
      return;
    }
    // En el orden en que se muestran los packs: así se pagan (el aviso nombra el primero).
    const items = catalog.packs
      .filter((p) => (quantities[p.id] ?? 0) > 0)
      .map((p) => ({ packDefinitionId: p.id, quantity: quantities[p.id] ?? 0 }));
    if (items.length === 0) {
      setError("Elegí al menos un pack.");
      setSubmitting(false);
      return;
    }
    if (preventaReqs.requiresSchoolData) {
      if (identPlan.usesStudentIdentification) {
        if (albumRosterEntryId == null) {
          setError(
            identPlan.rosterEffectivelyRequired
              ? "Elegí un alumno de la lista del colegio para poder continuar."
              : "Antes de pagar: elegí un alumno de la lista o cargá los datos a mano (si el colegio lo permite)."
          );
          setSubmitting(false);
          return;
        }
      } else {
        if (courses.length === 0 ? !studentCourseText.trim() : !schoolCourseId) {
          setError(courses.length === 0 ? "Escribí el curso o división." : "Seleccioná el curso o división.");
          setSubmitting(false);
          return;
        }
        if (!studentFirstName.trim() || !studentLastName.trim()) {
          setError("Completá nombre y apellido del alumno.");
          setSubmitting(false);
          return;
        }
      }
    }
    const idempotencyKey = getSubmitAttemptKey();
    try {
      const body: Record<string, unknown> = {
        albumId: catalog.album.id,
        buyerEmail: normalizedEmail,
        buyerName: buyerName.trim(),
        buyerPhone: buyerPhone.trim(),
        items,
      };
      if (preventaReqs.requiresSchoolData) {
        if (identPlan.usesStudentIdentification) {
          body.albumRosterEntryId = albumRosterEntryId;
        } else {
          if (courses.length === 0) {
            body.studentCourseText = studentCourseText.trim();
          } else {
            body.schoolCourseId = schoolCourseId;
          }
          body.studentFirstName = studentFirstName.trim();
          body.studentLastName = studentLastName.trim();
        }
      }
      if (organizerReferralSchoolId != null) {
        body.organizerReferralSchoolId = organizerReferralSchoolId;
      }
      // Cada pedido guarda un solo pack (de eso dependen el canje y el diseño del libro). Con
      // varios packs distintos se arma un pedido por pack y se pagan uno después del otro: al
      // volver de Mercado Pago, la pantalla de pago exitoso ofrece pagar el siguiente.
      const creados: Array<{ preCompraOrderId: number; albumOrderId: number }> = [];
      for (const item of items) {
        const res = await fetch(pagoSimulado ? "/api/precompra/order/test" : "/api/precompra/order", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-idempotency-key":
              items.length > 1 ? `${idempotencyKey}:pack-${item.packDefinitionId}` : idempotencyKey,
          },
          body: JSON.stringify({ ...body, items: [item] }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new PreventaOrderError(
            typeof data?.error === "string" && data.error.trim() ? data.error : "No se pudo iniciar el pedido",
          );
        }
        const pcId = Number(data.preCompraOrderId ?? data.order?.id);
        const aoId = Number(data.orderId);
        if (!pcId || !aoId) throw new Error("No se pudo iniciar el pedido");
        creados.push({ preCompraOrderId: pcId, albumOrderId: aoId });
      }

      const { preCompraOrderId, albumOrderId } = creados[0];

      if (pagoSimulado) {
        router.push(`/pago-simulado/${albumOrderId}`);
        return;
      }

      const prefRes = await fetch("/api/payments/mp/create-preference", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: albumOrderId, orderType: "ALBUM_ORDER" }),
      });
      const prefData = await prefRes.json();
      if (prefRes.ok && prefData?.initPoint) {
        window.location.href = prefData.initPoint;
        return;
      }
      router.push(`/order/${preCompraOrderId}/selfies`);
    } catch (err) {
      submitAttemptKeyRef.current = null;
      // Si el servidor explicó por qué no armó el pedido, se le muestra eso a la familia; si no,
      // el aviso genérico (antes se tapaba siempre y parecía un problema de conexión).
      setError(
        err instanceof PreventaOrderError
          ? err.message
          : "Hubo un problema preparando tu compra. Por favor intentá nuevamente.",
      );
      setSubmitting(false);
    } finally {
      // Si todo sale bien, redirige y mantenemos el bloqueo para evitar doble submit.
    }
  };

  const scrollToForm = () => {
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  /** Desde el selector del encabezado: lleva a la tarjeta del pack y la resalta. */
  const scrollToPack = (packId: number) => {
    setHighlightPackId(packId);
    document.getElementById(`preventa-pack-${packId}`)?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
    window.setTimeout(() => {
      setHighlightPackId((current) => (current === packId ? null : current));
    }, 4500);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#fafafa] flex items-center justify-center p-6">
        <p className="text-[#6b7280] text-sm">Cargando…</p>
      </div>
    );
  }

  if (cerrada && !catalog) {
    return (
      <div className="min-h-screen bg-[#fafafa] flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-xl rounded-2xl border border-[#e7e1da] bg-white p-6 sm:p-10 shadow-md">
          <p className="m-0 text-sm font-semibold uppercase tracking-wide text-[#a8652e]">Preventa cerrada</p>
          <h1 className="m-0 mt-2 text-2xl sm:text-3xl font-bold text-[#1a1a1a]">
            {cerrada.motivo === "fotos" ? "Las fotos ya están publicadas" : "La preventa ya terminó"}
          </h1>
          <p className="m-0 mt-3 text-sm sm:text-base text-[#4b5563]">
            {cerrada.motivo === "fotos"
              ? "La preventa cerró porque el fotógrafo ya subió las fotos"
              : "Pasó la fecha máxima para comprar en preventa"}
            {cerrada.albumTitle ? ` de «${cerrada.albumTitle}»` : ""}.{" "}
            {cerrada.motivo === "fotos"
              ? "Ahora podés buscar tus fotos y comprarlas en la galería."
              : "Cuando se publiquen las fotos vas a poder buscarlas y comprarlas en la galería."}
          </p>
          <p className="m-0 mt-3 text-sm text-[#6b7280]">
            Si ya compraste en la preventa, no tenés que hacer nada acá: usá el link del correo de tu compra para
            elegir tus fotos.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            {cerrada.galeriaUrl ? (
              <Link
                href={cerrada.galeriaUrl}
                className="inline-flex min-h-11 items-center justify-center rounded-full bg-[#c27b3d] px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#b26f36] transition-colors"
              >
                Ir a la galería
              </Link>
            ) : null}
            <Link
              href="/cliente/recuperar-pack"
              className="inline-flex min-h-11 items-center justify-center rounded-full border border-[#e5e7eb] px-6 py-2.5 text-sm font-semibold text-[#374151] hover:bg-[#f9fafb] transition-colors"
            >
              Ya compré: pedir mi link
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (error && !catalog) {
    return (
      <div className="min-h-screen bg-[#fafafa] flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-5xl rounded-2xl border border-[#f1c4c4] bg-white p-6 sm:p-10 shadow-md">
          <div className="flex flex-col md:flex-row md:items-start gap-6">
            <div className="shrink-0 flex md:flex-col items-center md:items-start gap-4">
              <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[#fee2e2] text-red-600 text-xl">
                !
              </span>
              <p className="text-sm font-semibold uppercase tracking-wide text-[#b91c1c] md:mt-2">
                Preventa no disponible
              </p>
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl sm:text-3xl font-bold text-[#1a1a1a]">
                No se pudo cargar esta preventa
              </h1>
              <p className="text-sm sm:text-base text-[#6b7280] mt-3">{error}</p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link
                  href="/"
                  className="inline-flex items-center justify-center rounded-full bg-[#c27b3d] px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#b26f36] transition-colors"
                >
                  Volver al inicio
                </Link>
                <Link
                  href="/"
                  className="inline-flex items-center justify-center rounded-full border border-[#e5e7eb] px-6 py-2.5 text-sm font-semibold text-[#374151] hover:bg-[#f9fafb] transition-colors"
                >
                  Ir a la página principal
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!catalog) return null;

  const isTestPreviewUi =
    Boolean(testClientPreview || catalog.album.isTestPreview) && !catalog.album.demoPresentacion;

  const packs = catalog.packs;
  const fotosPublicadas = catalog.album.fotosPublicadas === true;
  const textos = textosDeCompra({ fotosPublicadas, cantidadDePacks: packs.length });
  const totalItems = Object.values(quantities).reduce((a, b) => a + b, 0);
  /** Packs distintos elegidos: con más de uno se pagan por separado, uno después del otro. */
  const packsElegidos = packs.filter((p) => (quantities[p.id] ?? 0) > 0);
  const totalArs = packs.reduce((sum, p) => sum + (quantities[p.id] ?? 0) * p.price, 0);
  const minPrice = Math.min(...packs.map((p) => p.price));

  const photographer = catalog.album.photographer;
  const lab = catalog.album.lab;
  const brandName = (lab?.name || photographer?.name || "").trim();
  const schoolLogoUrl = isSchool ? catalog.album.school?.logoUrl : null;
  const topBrandLogoUrl = photographer?.logoUrl || lab?.logoUrl || null;
  const topBrandAlt = photographer?.name || lab?.name || "";
  const schoolName = catalog.album.school?.name;
  const headerTitle = isSchool && schoolName ? schoolName : catalog.album.title;
  const showAlbumSubtitle =
    isSchool && schoolName && catalog.album.title.trim() !== schoolName.trim();

  const sharedCloseAt = sharedPackCloseAt(packs);
  const buyUntil = sharedCloseAt ? formatDateBuyUntil(sharedCloseAt) : null;
  const buyUntilHint =
    !buyUntil && hasAnyPackCloseAt(packs)
      ? "La fecha de cierre depende del pack que elijas."
      : null;
  const redemptionSelected = redemptionLabelForSelection(packs, quantities);
  const redemptionCommon = singleSharedRedemption(packs);
  const extras = catalog.extrasHint ?? { digitalExtraFromArs: null, printExtraFromArs: null };
  const hasExtras =
    (extras.digitalExtraFromArs != null && extras.digitalExtraFromArs > 0) ||
    (extras.printExtraFromArs != null && extras.printExtraFromArs > 0);

  const heroPriceLabel =
    totalItems > 0
      ? `$${totalArs.toLocaleString("es-AR")}`
      : packs.length === 1
        ? `$${packs[0].price.toLocaleString("es-AR")}`
        : `Desde $${minPrice.toLocaleString("es-AR")}`;

  /** "Ahorrás $X" sólo cuando el combo se puede armar con packs sueltos más caros. */
  const savingsByPackId = new Map<number, number>();
  for (const pack of packs) {
    const ahorro = packSavingsArs(pack, packs);
    if (ahorro != null) savingsByPackId.set(pack.id, ahorro);
  }
  /** Con un solo pack no hay nada que elegir; con varios, el padre tiene que verlos a todos. */
  const showPackChooser = packs.length > 1 && totalItems === 0;

  const purchaseDeadlineLine = redemptionSelected
    ? `Tenés tiempo para usar lo comprado hasta el ${redemptionSelected}.`
    : redemptionCommon
      ? `Tenés tiempo para usar lo comprado hasta el ${redemptionCommon}.`
      : packs.some((p) => p.redemptionDeadlineAt)
        ? "El plazo para usar lo comprado depende del pack que elijas (lo ves al elegir cantidad)."
        : null;

  return (
    <div className="min-h-screen w-full min-w-0 bg-[#fafafa] text-[#1a1a1a]">
      {isTestPreviewUi ? <AlbumTestModeClientBanner /> : null}
      <header className="bg-white border-b border-[#e8e8e8] pt-6 pb-6 sm:pt-8 sm:pb-8">
        <div className={`${PAGE_SHELL} flex flex-col gap-5 sm:gap-6`}>
          {topBrandLogoUrl ? (
            <div className="flex justify-center w-full">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={topBrandLogoUrl}
                alt={topBrandAlt ? `Logo ${topBrandAlt}` : ""}
                className="h-24 w-auto max-w-[min(100%,16rem)] sm:h-28 object-contain object-center"
              />
            </div>
          ) : null}
          <div className="flex items-stretch gap-3 min-w-0">
            {schoolLogoUrl ? (
              <div className="shrink-0 self-stretch flex items-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={schoolLogoUrl}
                  alt={schoolName ? `Escudo ${schoolName}` : ""}
                  className="h-full w-auto max-w-[4.5rem] sm:max-w-[5rem] rounded-xl object-contain bg-[#f3f4f6] border border-[#e5e7eb]"
                />
              </div>
            ) : null}
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#c27b3d] mb-1">{textos.etiqueta}</p>
              <h1 className="text-2xl sm:text-3xl lg:text-4xl font-bold leading-tight tracking-tight">
                {headerTitle}
              </h1>
              {showAlbumSubtitle && (
                <p className="text-sm text-[#6b7280] mt-1">{catalog.album.title}</p>
              )}
              {brandName ? (
                <p className="text-xs text-[#9ca3af] mt-2">Fotos a cargo de {brandName}</p>
              ) : null}
            </div>
          </div>
        </div>
      </header>

      <main className={`${PAGE_SHELL} flex flex-col items-stretch gap-10 lg:gap-12 pt-6 sm:pt-8 pb-28 sm:pb-14 lg:pb-16`}>
        {fotosPublicadas ? (
          <nav
            aria-label="Otras opciones"
            className="w-full min-w-0 max-w-6xl mx-auto grid gap-3 sm:grid-cols-2"
          >
            {/* Las fotos ya se publicaron: quien todavía no compró puede verlas antes de elegir el pack. */}
            {slug ? (
              <Link
                href={`/album/${encodeURIComponent(slug)}?ver=fotos`}
                className="flex min-h-12 items-center justify-between gap-3 rounded-xl border-2 border-[#c27b3d] bg-[#fffbf7] px-4 py-3 text-[#7a4a1f] no-underline"
              >
                <span>
                  <strong className="block text-base">Ver las fotos primero</strong>
                  <span className="text-sm">Buscá a tu hijo/a en el álbum (también con una selfie) y después elegí el pack.</span>
                </span>
                <span aria-hidden className="text-xl">→</span>
              </Link>
            ) : null}
            <Link
              href="/cliente/recuperar-pack"
              className="flex min-h-12 items-center justify-between gap-3 rounded-xl border-2 border-[#2f7d5b] bg-[#eef6f1] px-4 py-3 text-[#1f5b3f] no-underline"
            >
              <span>
                <strong className="block text-base">Ya pagué mi pack, quiero canjear</strong>
                <span className="text-sm">Te mandamos de nuevo tu link personal para elegir las fotos.</span>
              </span>
              <span aria-hidden className="text-xl">→</span>
            </Link>
          </nav>
        ) : null}
        {/* 1 — Hero: items-stretch + w-full evita columna estrecha (flex/items-center sobre el padre). */}
        <section className="w-full min-w-0 max-w-6xl mx-auto rounded-2xl bg-white border border-[#e5e7eb] p-5 sm:p-8 lg:p-10 shadow-md">
          <div className="flex w-full min-w-0 flex-col items-stretch gap-5 sm:gap-6 text-center">
            <p className="w-full text-pretty text-[#4b5563] text-sm sm:text-base leading-relaxed">
              {textos.bajada}
            </p>
            {showPackChooser ? (
              <div className="w-full">
                <p className="text-xs text-[#9ca3af] uppercase tracking-wide mb-2 text-center">
                  Elegí tu opción
                </p>
                <ul className="m-0 flex list-none flex-col gap-2 p-0 text-left">
                  {packs.map((pack) => {
                    const ahorro = savingsByPackId.get(pack.id);
                    return (
                      <li key={pack.id} className="min-w-0">
                        <button
                          type="button"
                          onClick={() => scrollToPack(pack.id)}
                          className={`flex w-full min-w-0 items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition-colors ${
                            pack.isRecommended
                              ? "border-[#c27b3d] bg-[#fffbf7] hover:bg-[#fef7f3]"
                              : "border-[#e5e7eb] bg-white hover:bg-[#fafafa]"
                          }`}
                        >
                          <span className="flex min-w-0 flex-col gap-0.5">
                            {pack.isRecommended ? (
                              <span className="text-[11px] font-bold uppercase tracking-wide text-[#c27b3d]">
                                Recomendado
                              </span>
                            ) : null}
                            <span className="line-clamp-2 text-sm font-semibold text-[#1a1a1a] sm:text-base">
                              {pack.name}
                            </span>
                            {ahorro != null ? (
                              <span className="text-xs font-medium text-[#c27b3d]">
                                Ahorrás ${ahorro.toLocaleString("es-AR")}
                              </span>
                            ) : null}
                          </span>
                          <span className="flex shrink-0 flex-col items-end">
                            {pack.listPriceArs ? (
                              <span className="text-xs tabular-nums text-[#9ca3af] line-through">
                                ${pack.listPriceArs.toLocaleString("es-AR")}
                              </span>
                            ) : null}
                            <span className="text-base font-bold tabular-nums text-[#1a1a1a] sm:text-lg">
                              ${pack.price.toLocaleString("es-AR")}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : (
              <div className="w-full">
                <p className="text-xs text-[#9ca3af] uppercase tracking-wide mb-2">Precio</p>
                <p className="text-3xl sm:text-4xl lg:text-5xl font-bold text-[#1a1a1a] tabular-nums tracking-tight break-words">
                  {heroPriceLabel}
                </p>
                {totalItems > 1 && (
                  <p className="text-sm text-[#6b7280] mt-2">{totalItems} unidades</p>
                )}
              </div>
            )}
            {buyUntil ? (
              <p className="w-full text-sm sm:text-base font-medium text-[#374151] text-pretty">
                Podés comprar hasta el <span className="text-[#c27b3d]">{buyUntil}</span>
              </p>
            ) : null}
            <div className="flex w-full min-w-0 flex-col items-stretch gap-2 pt-2">
              <Button
                type="button"
                variant="primary"
                className="inline-flex w-full min-h-[3rem] items-center justify-center px-6 py-3.5 text-base font-semibold whitespace-nowrap"
                onClick={scrollToForm}
              >
                {textos.botonComprar}
              </Button>
              <p className="text-xs text-[#6b7280]">Pago seguro online</p>
            </div>
          </div>
        </section>

        {/* Pack selection + qué incluye */}
        <form
          id="preventa-form"
          ref={formRef}
          onSubmit={handleSubmit}
          className="flex w-full min-w-0 flex-col items-stretch gap-10 lg:gap-12"
        >
          <section className="w-full min-w-0 space-y-3 sm:space-y-4" id="elegi-pack">
            <h2 className="text-xl sm:text-2xl font-bold text-[#1a1a1a]">¿Qué incluye tu pack?</h2>
            <p className="text-sm sm:text-base text-[#6b7280] w-full sm:w-4/5">
              Elegí el pack que más te convenga y sumá unidades si necesitás más.
            </p>
          </section>

          {error && (
            <div className="w-full min-w-0 p-4 rounded-xl bg-red-50 text-red-800 text-sm border border-red-100">
              {error}
            </div>
          )}

          <div className={`min-w-0 ${packGridClassName(packs.length)}`}>
            {packs.map((pack) => {
              const ahorro = savingsByPackId.get(pack.id);
              const { giftLines, otherLines } = splitPackDescription(pack.description);
              return (
              <div
                key={pack.id}
                id={`preventa-pack-${pack.id}`}
                className={`${packCardMaxWidthClass(packs.length)} scroll-mt-24 rounded-2xl transition-shadow duration-300 ${
                  highlightPackId === pack.id
                    ? "ring-2 ring-[#c27b3d] ring-offset-2 shadow-lg"
                    : ""
                }`}
              >
                <Card
                  className={`overflow-hidden rounded-2xl p-0 h-full flex flex-col shadow-md hover:shadow-lg transition-shadow duration-200 ${
                    pack.isRecommended ? "border-2 border-[#c27b3d]" : "border-[#e5e7eb]"
                  }`}
                >
                  {/* En el celular la foto va baja: si ocupa una pantalla entera, el resto de los packs no existe. */}
                  <div className="relative w-full h-36 sm:h-auto sm:aspect-square bg-gradient-to-br from-[#fef7f3] to-[#f3f4f6] border-b border-[#f0f0f0]">
                    {pack.coverImageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={pack.coverImageUrl}
                        alt=""
                        className="absolute inset-0 w-full h-full object-cover"
                      />
                    ) : (
                      <div className="absolute inset-0 flex items-center justify-center text-sm font-semibold text-[#c27b3d] px-4 text-center">
                        {textos.sinPortada}
                      </div>
                    )}
                    {pack.hasDesignPreview ? (
                      <button
                        type="button"
                        onClick={() => setPack3d({ id: pack.id, name: pack.name })}
                        className="absolute bottom-3 right-3 inline-flex min-h-12 items-center gap-2 rounded-full bg-[#c27b3d] px-5 text-base font-bold text-white shadow-lg ring-4 ring-white/80 hover:bg-[#a9662d] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c27b3d]"
                      >
                        {/* Un punto que late, para que se note que el pack se puede ver en 3D. */}
                        <span aria-hidden className="relative flex h-2.5 w-2.5">
                          <span className="absolute inline-flex h-full w-full rounded-full bg-white opacity-75 motion-safe:animate-ping" />
                          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-white" />
                        </span>
                        Ver en 3D
                      </button>
                    ) : null}
                  </div>
                  <div className="flex flex-1 flex-col p-5 sm:p-6 gap-4 min-h-0">
                    <div className="space-y-2">
                      {pack.isRecommended ? (
                        <span className="inline-flex items-center rounded-full bg-[#c27b3d] px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-white">
                          Recomendado
                        </span>
                      ) : null}
                      <h3 className="text-lg sm:text-xl font-bold text-[#1a1a1a] leading-snug">
                        {pack.name}
                      </h3>
                      {pack.listPriceArs ? (
                        <p className="flex flex-wrap items-center gap-2 text-sm">
                          <span className="text-[#9ca3af] line-through tabular-nums">
                            Lista ${pack.listPriceArs.toLocaleString("es-AR")}
                          </span>
                          {pack.discountPercent ? (
                            <span className="inline-flex items-center rounded-full bg-[#16a34a] px-2.5 py-0.5 text-xs font-bold text-white">
                              {pack.discountPercent}% OFF preventa
                            </span>
                          ) : null}
                        </p>
                      ) : null}
                      <p className="text-2xl sm:text-3xl font-bold text-[#c27b3d] tabular-nums tracking-tight">
                        ${pack.price.toLocaleString("es-AR")}
                      </p>
                      {ahorro != null ? (
                        <p className="inline-flex items-center rounded-lg bg-[#fef7f3] px-2.5 py-1 text-xs font-semibold text-[#c27b3d]">
                          Ahorrás ${ahorro.toLocaleString("es-AR")} contra comprarlos por separado
                        </p>
                      ) : null}
                    </div>
                    {pack.hasDesignPreview ? (
                      <button
                        type="button"
                        onClick={() => setPack3d({ id: pack.id, name: pack.name })}
                        className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-[#c27b3d] bg-[#fef7f3] px-4 text-base font-bold text-[#c27b3d] hover:bg-[#fdeee3] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c27b3d]"
                      >
                        <span aria-hidden>🔄</span>
                        Ver cómo queda en 3D
                      </button>
                    ) : null}
                    {giftLines.length > 0 ? (
                      <div className="rounded-xl border border-[#16a34a]/30 bg-[#f0fdf4] p-3 sm:p-4 space-y-1.5">
                        {giftLines.map((line, i) => (
                          <p key={i} className="flex gap-2 text-sm sm:text-[15px] leading-relaxed text-[#14532d]">
                            <span aria-hidden>🎁</span>
                            <span className="min-w-0">{line}</span>
                          </p>
                        ))}
                      </div>
                    ) : null}
                    <div className="flex items-center justify-center gap-3 sm:gap-4 py-1">
                      <button
                        type="button"
                        onClick={() => handleQuantity(pack.id, -1)}
                        className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl border-2 border-[#e5e7eb] text-xl font-medium text-[#374151] hover:bg-[#fafafa] active:scale-[0.98] transition-transform"
                        aria-label="Menos"
                      >
                        −
                      </button>
                      <span className="min-w-[2.5rem] text-center text-lg font-bold tabular-nums">
                        {quantities[pack.id] ?? 0}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleQuantity(pack.id, 1)}
                        className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl border-2 border-[#e5e7eb] text-xl font-medium text-[#374151] hover:bg-[#fafafa] active:scale-[0.98] transition-transform"
                        aria-label="Más"
                      >
                        +
                      </button>
                    </div>
                    {pack.benefits.length > 0 && (
                      <div className="border-t border-[#f3f4f6] pt-4 mt-auto space-y-3">
                        <p className="text-xs font-semibold text-[#9ca3af] uppercase tracking-wide">
                          Qué incluye
                        </p>
                        <ul className="space-y-2.5">
                          {pack.benefits.map((b, i) => (
                            <li key={i} className="flex gap-3 text-sm sm:text-[15px] text-[#374151] leading-relaxed">
                              <span className="text-[#c27b3d] shrink-0 mt-0.5" aria-hidden>
                                ✓
                              </span>
                              <span className="min-w-0">{b.line}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {otherLines.length > 0 ? (
                      <div className="text-sm text-[#6b7280] leading-relaxed border-t border-[#f3f4f6] pt-4 space-y-2">
                        {otherLines.map((line, i) => (
                          <p key={i}>{line}</p>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </Card>
              </div>
              );
            })}
          </div>

          {packs.some((p) => p.coverImageUrl) ? (
            <p className="-mt-6 lg:-mt-8 text-center text-xs text-[#9ca3af]">
              Las imágenes de los packs son ilustrativas.
            </p>
          ) : null}

          {pack3d ? (
            <VistaDemoPlantilla3D
              templateId={`pack-${pack3d.id}`}
              url={`/api/public/album/${encodeURIComponent(slug)}/preventa-packs/${pack3d.id}/vista-3d`}
              nombre={pack3d.name}
              subtitulo="Con fotos y nombres de ejemplo · arrastrá para girarlo"
              onClose={() => setPack3d(null)}
            />
          ) : null}

          {/* 4 — Cómo funciona */}
          <section className="w-full min-w-0 space-y-4 sm:space-y-5">
            <h2 className="text-xl sm:text-2xl font-bold text-[#1a1a1a]">¿Cómo funciona?</h2>
            <ol className="grid w-full min-w-0 grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 lg:gap-5 list-none p-0 m-0">
              {textos.pasos.map((s, i) => (
                <li
                  key={i}
                  className="flex min-w-0 gap-3 rounded-2xl bg-white border border-[#e5e7eb] p-4 sm:p-5 shadow-md"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#fef7f3] text-sm font-bold text-[#c27b3d]">
                    {i + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold text-[#1a1a1a] leading-snug">{s.title}</p>
                    <p className="text-sm text-[#6b7280] mt-1.5 leading-relaxed">{s.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          {/* 5 — Extras */}
          {hasExtras && (
            <section className="w-full min-w-0 rounded-2xl bg-[#fffbf7] border border-[#c27b3d]/25 p-5 sm:p-6 shadow-md space-y-3">
              <h2 className="text-xl sm:text-2xl font-bold text-[#1a1a1a]">¿Querés más fotos?</h2>
              <p className="text-sm sm:text-[15px] text-[#4b5563] leading-relaxed">
                Después de elegir las fotos del pack, podés sumar más si querés.{" "}
                <strong>{textos.extrasAparte}</strong>
              </p>
              <ul className="text-sm space-y-2">
                {extras.digitalExtraFromArs != null && extras.digitalExtraFromArs > 0 ? (
                  <li className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-4 border-b border-[#c27b3d]/10 pb-2">
                    <span className="text-[#374151]">Foto digital extra</span>
                    <span className="font-bold tabular-nums text-[#c27b3d]">
                      ${extras.digitalExtraFromArs.toLocaleString("es-AR")} c/u
                    </span>
                  </li>
                ) : null}
                {extras.printExtraFromArs != null && extras.printExtraFromArs > 0 ? (
                  <li className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-4 pt-1">
                    <span className="text-[#374151]">Impresión extra</span>
                    <span className="font-bold tabular-nums text-[#c27b3d]">
                      ${extras.printExtraFromArs.toLocaleString("es-AR")} c/u
                    </span>
                  </li>
                ) : null}
              </ul>
            </section>
          )}

          {/* 7 — Info (máx. 5 puntos) */}
          <section className="w-full min-w-0 rounded-2xl bg-white border border-[#e5e7eb] p-5 sm:p-6 shadow-md space-y-3">
            <h2 className="text-xl sm:text-2xl font-bold text-[#1a1a1a]">Información importante</h2>
            <ul className="text-sm sm:text-[15px] text-[#374151] space-y-2.5 list-disc pl-5 marker:text-[#c27b3d] leading-relaxed">
              {buyUntil ? <li>Podés comprar hasta el {buyUntil}.</li> : null}
              {!buyUntil && buyUntilHint ? <li>{buyUntilHint}</li> : null}
              {purchaseDeadlineLine ? <li>{purchaseDeadlineLine}</li> : null}
              <li>{textos.cuandoSeElige}</li>
              {catalog.album.requireClientApproval ? (
                <li>Algunos contenidos pueden requerir aprobación antes de verlos.</li>
              ) : !fotosPublicadas ? (
                <li>Te avisamos cuando puedas entrar a elegir.</li>
              ) : null}
              <li>Las digitales llegan por email y las impresiones se coordinan con el fotógrafo o la institución.</li>
            </ul>
          </section>

          {/* 8 — Términos y condiciones */}
          {catalog.album.publicSlug ? (
            <section className="w-full min-w-0">
              <PreventaTermsAccordion albumSlug={catalog.album.publicSlug} />
            </section>
          ) : null}

          {/* 9 — Preventa escolar */}
          {preventaReqs.requiresSchoolData && (
            <section className="w-full min-w-0 rounded-2xl bg-white border border-[#e5e7eb] p-5 sm:p-6 shadow-md space-y-2">
              <h2 className="text-xl sm:text-2xl font-bold text-[#1a1a1a]">{textos.seccionEscolar}</h2>
              <p className="text-sm sm:text-[15px] text-[#4b5563] leading-relaxed">
                Vamos a pedir datos del alumno y del adulto responsable para identificar correctamente la compra.
              </p>
              <p className="text-sm sm:text-[15px] text-[#4b5563] leading-relaxed">
                Después de pagar podés cargar una selfie para encontrar más rápido las fotos del alumno. Es opcional.
              </p>
            </section>
          )}

          {preventaReqs.requiresSchoolData && identPlan.usesStudentIdentification && (
            <PreventaSchoolStudentSection
              slug={slug}
              plan={identPlan}
              selectedRosterEntryId={albumRosterEntryId}
              onSelectRosterEntry={setAlbumRosterEntryId}
            />
          )}

          {/* Formulario compra */}
          <section className="w-full min-w-0 rounded-2xl bg-white border border-[#e5e7eb] p-5 sm:p-6 lg:p-8 shadow-md space-y-5">
            <h2 className="text-xl sm:text-2xl font-bold text-[#1a1a1a]">Tus datos</h2>
            {preventaReqs.requiresSchoolData ? (
              <div className="space-y-4">
                <div className="rounded-xl bg-[#f9fafb] border border-[#e5e7eb] p-4">
                  <p className="text-sm font-semibold text-[#1a1a1a]">{textos.datosEscolares}</p>
                  <p className="text-xs text-[#6b7280] mt-1">
                    {identPlan.usesStudentIdentification
                      ? "Datos del adulto responsable y contacto. El alumno lo cargaste arriba."
                      : "Usamos estos datos para asociar la compra al alumno."}
                  </p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-[#374151] mb-1">
                    Adulto responsable <span className="text-red-500">*</span>
                  </label>
                  <Input
                    value={buyerName}
                    onChange={(e) => setBuyerName(e.target.value)}
                    placeholder="Nombre y apellido"
                    required
                    className="w-full"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-[#374151] mb-1">
                    Email <span className="text-red-500">*</span>
                  </label>
                  <Input
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    spellCheck={false}
                    required
                    placeholder="tu@email.com"
                    value={buyerEmail}
                    onChange={(e) => setBuyerEmail(e.target.value)}
                    className="w-full"
                  />
                  {!buyerEmail.trim() ? (
                    <p className="text-xs text-[#6b7280] mt-1">
                      {EMAIL_EMPTY_PLACEHOLDER_COPY.preventa}
                    </p>
                  ) : null}
                  <EmailConfirmationHint
                    email={buyerEmail}
                    variant="preventa"
                    onApplySuggestion={setBuyerEmail}
                    className="mt-1"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-[#374151] mb-1">
                    Teléfono <span className="text-red-500">*</span>
                  </label>
                  <Input
                    value={buyerPhone}
                    onChange={(e) => setBuyerPhone(e.target.value)}
                    placeholder="WhatsApp o celular"
                    required
                    className="w-full"
                  />
                </div>
                {!identPlan.usesStudentIdentification && (
                  <div className="pt-2 border-t border-[#f3f4f6]">
                    <p className="text-sm font-semibold text-[#1a1a1a] mb-3">Alumno</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-sm font-medium text-[#374151] mb-1">Nombre *</label>
                        <Input
                          value={studentFirstName}
                          onChange={(e) => setStudentFirstName(e.target.value)}
                          placeholder="Nombre"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-[#374151] mb-1">Apellido *</label>
                        <Input
                          value={studentLastName}
                          onChange={(e) => setStudentLastName(e.target.value)}
                          placeholder="Apellido"
                          required
                        />
                      </div>
                    </div>
                    <div className="mt-3">
                      <label className="block text-sm font-medium text-[#374151] mb-1">Curso / división *</label>
                      {courses.length === 0 ? (
                        <Input
                          value={studentCourseText}
                          onChange={(e) => setStudentCourseText(e.target.value)}
                          placeholder="Ej.: 7mo A"
                          maxLength={60}
                          required
                        />
                      ) : (
                        <select
                          value={schoolCourseId ?? ""}
                          onChange={(e) => setSchoolCourseId(e.target.value ? Number(e.target.value) : null)}
                          required
                          className="w-full px-4 py-3 border border-[#e5e7eb] rounded-xl text-[#1a1a1a] focus:outline-none focus:ring-2 focus:ring-[#c27b3d]"
                        >
                          <option value="">Seleccionar…</option>
                          {courses.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                              {c.division ? ` ${c.division}` : ""}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-sm text-[#6b7280]">
                  Te vamos a enviar el comprobante y el acceso cuando esté listo el álbum.
                </p>
                <div>
                  <label className="block text-sm font-medium text-[#374151] mb-1">
                    Nombre y apellido <span className="text-red-500">*</span>
                  </label>
                  <Input
                    required
                    placeholder="Nombre y apellido"
                    value={buyerName}
                    onChange={(e) => setBuyerName(e.target.value)}
                    className="w-full"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-[#374151] mb-1">
                    WhatsApp / teléfono <span className="text-red-500">*</span>
                  </label>
                  <Input
                    required
                    placeholder="WhatsApp o celular"
                    value={buyerPhone}
                    onChange={(e) => setBuyerPhone(e.target.value)}
                    className="w-full"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-[#374151] mb-1">
                    Email <span className="text-red-500">*</span>
                  </label>
                  <Input
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    spellCheck={false}
                    required
                    placeholder="Donde te enviamos el comprobante"
                    value={buyerEmail}
                    onChange={(e) => setBuyerEmail(e.target.value)}
                    className="w-full"
                  />
                  {!buyerEmail.trim() ? (
                    <p className="text-xs text-[#6b7280] mt-1">
                      {EMAIL_EMPTY_PLACEHOLDER_COPY.preventa}
                    </p>
                  ) : null}
                  <EmailConfirmationHint
                    email={buyerEmail}
                    variant="preventa"
                    onApplySuggestion={setBuyerEmail}
                    className="mt-1"
                  />
                </div>
              </div>
            )}

            {packsElegidos.length > 1 ? (
              <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
                <p className="font-semibold">Elegiste {packsElegidos.length} packs: se pagan por separado.</p>
                <p className="mt-1">
                  Primero pagás «{packsElegidos[0].name}». Cuando termines, te mostramos el botón
                  para pagar {packsElegidos.length === 2 ? `«${packsElegidos[1].name}»` : "los que siguen"}.
                </p>
              </div>
            ) : null}

            <div className="hidden sm:block w-full min-w-0 pt-2">
              <Button
                type="submit"
                variant="primary"
                className="inline-flex w-full min-h-[3rem] items-center justify-center py-3.5 text-base font-semibold whitespace-normal"
                disabled={
                  submitting ||
                  isTestPreviewUi ||
                  totalItems === 0 ||
                  (preventaReqs.requiresSchoolData &&
                    identPlan.usesStudentIdentification &&
                    albumRosterEntryId == null)
                }
              >
                {submitting ? (
                  <span className="inline-flex items-center gap-2">
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                    Redirigiendo al pago...
                  </span>
                ) : isTestPreviewUi ? (
                  "Vista simulada (sin pago)"
                ) : (
                  "Ir a pagar"
                )}
              </Button>
              {submitting ? (
                <p className="text-xs text-center text-[#374151] mt-2 font-medium">
                  Estamos preparando tu compra. No cierres esta pantalla.
                </p>
              ) : null}
              {isTestPreviewUi ? (
                <p className="text-xs text-center text-amber-900 mt-2">
                  En modo prueba no se puede avanzar al pago ni generar pedidos.
                </p>
              ) : null}
              {!isTestPreviewUi && totalItems === 0 && (
                <p className="text-xs text-center text-[#9ca3af] mt-2">Elegí al menos un pack arriba.</p>
              )}
            </div>
          </section>
        </form>
      </main>

      {/* Sticky móvil */}
      <div data-dnxbot-evitar="" className="fixed bottom-0 left-0 right-0 z-40 sm:hidden border-t border-[#e8e8e8] bg-white/95 backdrop-blur-md py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className={`${PAGE_SHELL} flex min-w-0 flex-col gap-2`}>
          {submitting ? (
            <p className="w-full text-center text-xs font-medium text-[#374151]">
              Estamos preparando tu compra. No cierres esta pantalla.
            </p>
          ) : null}
          <div className="flex min-w-0 items-center gap-3">
          <div className="flex-1 min-w-0">
            <p className="text-[10px] uppercase tracking-wide text-[#9ca3af]">Total</p>
            <p className="text-xl font-bold tabular-nums truncate">
              {totalItems > 0 ? `$${totalArs.toLocaleString("es-AR")}` : "—"}
            </p>
          </div>
          <Button
            type="submit"
            form="preventa-form"
            variant="primary"
            className="inline-flex shrink-0 min-w-[7.5rem] items-center justify-center px-5 py-3 font-semibold whitespace-normal"
            disabled={
              submitting ||
              isTestPreviewUi ||
              totalItems === 0 ||
              (preventaReqs.requiresSchoolData &&
                identPlan.usesStudentIdentification &&
                albumRosterEntryId == null)
            }
          >
            {submitting ? (
              <span className="inline-flex items-center gap-2">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                Procesando...
              </span>
            ) : isTestPreviewUi ? (
              "Simulación"
            ) : (
              "Pagar"
            )}
          </Button>
          </div>
        </div>
      </div>

    </div>
  );
}
