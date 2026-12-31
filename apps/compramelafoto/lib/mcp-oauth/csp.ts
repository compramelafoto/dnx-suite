/**
 * CSP de la pantalla de consentimiento del conector: la política global con el
 * marco prohibido (`frame-ancestors 'none'`) y un `form-action` que deja volver
 * a claude.ai (u otro cliente) tras autorizar. Función pura, sin dependencias.
 */
export function buildConsentCsp(globalCsp: string): string {
  const directives = globalCsp
    .split(";")
    .map((d) => d.trim())
    .filter(Boolean)
    .filter((d) => !/^(frame-ancestors|form-action)(\s|$)/.test(d));
  directives.push("form-action 'self' https:", "frame-ancestors 'none'");
  return directives.join("; ");
}
