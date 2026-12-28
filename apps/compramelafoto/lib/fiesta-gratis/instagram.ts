/**
 * Usuario de Instagram a partir de lo que escriba la persona: «@Juana.Perez», el enlace al
 * perfil o el usuario solo. Devuelve el usuario sin arroba, o `null` si no es válido.
 */
export function usuarioDeInstagram(texto: string | null | undefined): string | null {
  const limpio = (texto ?? "")
    .trim()
    .replace(/^(https?:\/\/)?(www\.|m\.)?(instagram\.com|instagr\.am)\//i, "")
    .replace(/^@/, "")
    .replace(/[/?#].*$/, "")
    .toLowerCase();
  return /^(?!.*\.\.)(?!\.)[a-z0-9._]{1,30}(?<!\.)$/.test(limpio) ? limpio : null;
}
