import { APPOINTMENT_STATUS } from "@/lib/constants";

/**
 * Estado de una cita en un historial. Una cita pasada que nadie cerró no está
 * "Confirmada" ni "En consulta": se dice que quedó abierta.
 */
export function historyStatusLabel(status: string, date: string): string {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Santo_Domingo" });
  if (date.slice(0, 10) < today) {
    if (status === "PENDING" || status === "CONFIRMED") return "Sin registrar asistencia";
    if (status === "ARRIVED" || status === "IN_PROGRESS") return "Quedó sin cerrar";
  }
  return APPOINTMENT_STATUS[status as keyof typeof APPOINTMENT_STATUS]?.label ?? status;
}
