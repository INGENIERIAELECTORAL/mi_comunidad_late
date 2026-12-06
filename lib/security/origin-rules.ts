export function normalizeOrigin(value: string): string {
  return value.trim().replace(/\/+$/, "");
}

/** Peticiones sin `Origin` (curl, pruebas, algunos webviews) siguen exigiendo Bearer. */
export function isAllowedOrigin(origin: string | null, allowed: readonly string[]): boolean {
  if (!origin) return true;
  return allowed.map(normalizeOrigin).includes(normalizeOrigin(origin));
}
