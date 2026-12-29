/**
 * Fechas de calendario (cita, nacimiento). El servidor las envía como
 * medianoche UTC; leídas en la hora local de RD (UTC-4) caen en el día
 * anterior, así que se leen siempre en UTC.
 */
export function formatCalendarDate(
  value: string,
  options: Intl.DateTimeFormatOptions = { year: "numeric", month: "short", day: "numeric" },
): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("es-DO", { ...options, timeZone: "UTC" });
}

/** Si una fecha de calendario ya pasó, según el día en RD. */
export function isPastDay(date: string): boolean {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Santo_Domingo" });
  return date.slice(0, 10) < today;
}

/** Edad cumplida hoy, según el calendario de quien mira la página. */
export function ageFromBirthDate(value?: string | null): number | null {
  if (!value) return null;
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  const now = new Date();
  let age = now.getFullYear() - year;
  const months = now.getMonth() + 1 - month;
  if (months < 0 || (months === 0 && now.getDate() < day)) age--;
  return age >= 0 ? age : null;
}
