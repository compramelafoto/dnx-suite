/** «ana@gmail.com» → «a***@gmail.com» */
export function enmascarar(email: string): string {
  const [u, d] = email.split("@");
  if (!d) return "***";
  return `${u.charAt(0)}***@${d}`;
}
