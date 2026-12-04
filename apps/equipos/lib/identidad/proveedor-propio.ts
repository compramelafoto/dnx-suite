import { randomBytes } from "node:crypto";
import type { IdentityProvider } from "./proveedor";

/**
 * Verificación propia (sin proveedor pago): la persona saca la foto del DNI y hace la prueba
 * de vida en `/verificacion/identidad`; el resultado lo decide el servidor en
 * `/api/identidad/propio`. No hay webhook: el resultado se aplica en el mismo pedido.
 */
export class PropioProvider implements IdentityProvider {
  name = "propio";

  async startSession() {
    const providerRef = `propio_${randomBytes(12).toString("hex")}`;
    return { redirectUrl: "/verificacion/identidad", providerRef };
  }

  async parseWebhook() {
    return null;
  }
}
