import { NextRequest, NextResponse, after } from "next/server";
import { reportPhotographerSignup } from "@/lib/meta-capi";
import { prisma } from "@/lib/prisma";
import { guardarAtribucionVendedor } from "@/lib/vendedor/atribucion";
import { guardarOrigenEnUsuario } from "@/lib/origen-campania";
import { ReferralProgram, Role, TokenPurpose } from "@/lib/prisma";
import { hashPassword } from "@repo/auth";
import { randomBytes } from "crypto";
import { hashToken } from "@/lib/token-hash";
import { sendEmail } from "@/emails/send";
import { buildVerifyEmail } from "@/emails/templates/auth";
import { CC_PRODUCT_KEY } from "@/lib/cuantocobro/constants";
import { buildCuantoCobroSignupUserFields } from "@/lib/cuantocobro/user-access";
import { tryCreateReferralAttributionOnSignup } from "@/lib/referral/referral-signup-attribution";
import { getCountry } from "@/lib/international/countries";
import { normalizeWhatsapp } from "@/lib/international/whatsapp-phone";
import { signupSourceFromOrigen } from "@/lib/mcp-oauth/authorize";
import { resolveSignupReferralInput } from "@/lib/referral/resolve-signup-referral-input";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const name = (body.name ?? "").toString().trim();
    const email = (body.email ?? "").toString().trim().toLowerCase();
    const password = (body.password ?? "").toString();
    // Ref del formulario y, si no vino, de la cookie clf_ref del link de referido.
    const { refCode, sourceTypeRaw, sourceEntityRaw } = resolveSignupReferralInput(req, body);
    const marketingOptIn = !!body.marketingOptIn;
    const productSource = (body.productSource ?? body.signupSource ?? "").toString().trim().toLowerCase();

    if (!name || !email || !password) {
      return NextResponse.json(
        { error: "Nombre, email y contraseña son requeridos" },
        { status: 400 }
      );
    }

    // País (opcional: otras vías de alta no lo mandan). Si viene, tiene que ser un país soportado.
    const rawCountryCode = (body.countryCode ?? "").toString().trim();
    const signupCountry = rawCountryCode ? getCountry(rawCountryCode) : null;
    if (rawCountryCode && !signupCountry) {
      return NextResponse.json({ error: "País no válido" }, { status: 400 });
    }

    // Fotógrafos de otros países: WhatsApp obligatorio, con el código de su país, para guiarlos.
    let signupWhatsapp: string | null = null;
    if (signupCountry && signupCountry.code !== "AR") {
      const wa = normalizeWhatsapp(signupCountry.code, (body.whatsapp ?? "").toString());
      if (!wa.ok) return NextResponse.json({ error: wa.error }, { status: 400 });
      signupWhatsapp = wa.e164;
    }

    if (password.length < 6) {
      return NextResponse.json(
        { error: "La contraseña debe tener al menos 6 caracteres" },
        { status: 400 }
      );
    }

    // Verificar si el email ya existe
    const existingUser = await prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true },
    });

    if (existingUser) {
      return NextResponse.json(
        { error: "Este email ya está registrado" },
        { status: 400 }
      );
    }

    // Hash de la contraseña
    const hashedPassword = hashPassword(password);

    const ip = getClientIp(req);
    const userData: Record<string, unknown> = {
      email,
      name,
      password: hashedPassword,
      role: Role.PHOTOGRAPHER,
      marketingOptIn,
      workingCoverageRadiusKm: 50,
    };
    if (signupCountry) {
      userData.countryCode = signupCountry.code;
      userData.country = signupCountry.name;
    }
    if (signupWhatsapp) {
      userData.whatsapp = signupWhatsapp;
      userData.phone = signupWhatsapp;
    }
    if (marketingOptIn) {
      userData.marketingOptInAt = new Date();
      userData.marketingOptInIp = ip;
      userData.marketingOptInSource = "signup";
      userData.unsubscribeToken = randomBytes(24).toString("hex");
    }
    // Alta que arrancó en la pantalla del conector de Claude (el cliente de Prisma local aún no conoce la columna).
    const signupSource = signupSourceFromOrigen(
      typeof body.origen === "string" ? body.origen.trim().toLowerCase() : null
    );
    if (signupSource) userData.signupSource = signupSource;
    if (productSource === CC_PRODUCT_KEY) {
      Object.assign(userData, buildCuantoCobroSignupUserFields());
    }

    // Crear usuario como PHOTOGRAPHER
    const user = await prisma.user.create({
      data: userData as any,
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
      },
    });

    const verifyToken = randomBytes(32).toString("hex");
    const verifyExpires = new Date();
    verifyExpires.setHours(verifyExpires.getHours() + 24);
    const verifyUrl = `${process.env.APP_URL || "http://localhost:3000"}/verify-email?token=${verifyToken}`;

    await prisma.emailVerificationToken.create({
      data: {
        email,
        token: hashToken(verifyToken),
        purpose: TokenPurpose.VERIFY_EMAIL,
        expiresAt: verifyExpires,
      },
    });

    try {
      const { subject, html } = buildVerifyEmail({
        firstName: user.name || undefined,
        verifyUrl,
      });
      await sendEmail({
        to: user.email,
        subject,
        html,
        templateKey: "AUTH01_VERIFY_EMAIL",
        meta: { userId: user.id },
      });
    } catch (emailErr) {
      console.error("REGISTER PHOTOGRAPHER: error enviando verificación", emailErr);
    }

    await guardarAtribucionVendedor({ req, userId: user.id, rol: String(user.role) });
    await guardarOrigenEnUsuario({ req, userId: user.id });

    // Campañas de Meta: fotógrafo registrado (sale después de responder).
    after(() =>
      reportPhotographerSignup({
        user: { id: user.id, email: user.email, role: String(user.role) },
        req,
        method: "formulario",
      })
    );

    await tryCreateReferralAttributionOnSignup({
      referredUserId: user.id,
      referredUserEmail: email,
      referralProgram: ReferralProgram.PHOTOGRAPHER_REFERRAL,
      refCode,
      sourceTypeRaw,
      sourceEntityRaw,
      logContext: "REGISTER PHOTOGRAPHER",
    });

    return NextResponse.json(
      {
        success: true,
        message: "Cuenta de fotógrafo creada. Revisá tu email para verificarla.",
        user,
      },
      { status: 201 }
    );
  } catch (err: any) {
    console.error("REGISTER PHOTOGRAPHER ERROR >>>", err);
    return NextResponse.json(
      { error: "Error al crear cuenta", detail: String(err?.message ?? err) },
      { status: 500 }
    );
  }
}
