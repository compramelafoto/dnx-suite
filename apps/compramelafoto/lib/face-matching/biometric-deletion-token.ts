import crypto from "crypto";

/** Token firmado del enlace «Eliminar reconocimiento facial» de los correos. Vale 24 horas. */
export function generateBiometricDeletionToken(interestId: number, email: string): string {
  const secret = process.env.BIOMETRIC_DELETION_SECRET || process.env.CRON_SECRET || "default-secret-change-in-production";
  const expiresAt = Date.now() + 24 * 60 * 60 * 1000;
  const payload = `${interestId}:${email}:${expiresAt}`;
  const signature = crypto.createHmac("sha256", secret).update(payload).digest("hex");
  return Buffer.from(`${payload}:${signature}`).toString("base64url");
}
