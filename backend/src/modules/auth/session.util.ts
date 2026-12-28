/**
 * ¿La sesión se abrió antes del último cambio de contraseña?
 * `iat` viene en segundos, por eso el cambio se guarda con sessionCutoff().
 */
export function isSessionRevoked(
  issuedAt: number | undefined,
  passwordChangedAt: Date | null,
): boolean {
  if (!passwordChangedAt) return false;
  return (issuedAt ?? 0) * 1000 < passwordChangedAt.getTime();
}

/** Ahora, sin milisegundos: el token emitido en este mismo segundo sí vale. */
export function sessionCutoff(): Date {
  return new Date(Math.floor(Date.now() / 1000) * 1000);
}
