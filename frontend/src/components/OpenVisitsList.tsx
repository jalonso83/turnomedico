"use client";

import type { OpenVisit, VisitOutcome } from "@/lib/api";
import { APPOINTMENT_STATUS } from "@/lib/constants";
import { formatCalendarDate } from "@/lib/dates";

const OUTCOME_LABELS: Record<VisitOutcome, string> = {
  ATTENDED: "Completada",
  LEFT: "Se fue sin consulta",
  NO_SHOW: "No asistió",
};

/** Solo lo que la persona cambió; lo demás usa el final sugerido. */
export type VisitChoices = Record<string, VisitOutcome | "">;

/** Las visitas que ya tienen un final, elegido o sugerido. */
export function chosenVisits(visits: OpenVisit[], choices: VisitChoices) {
  return visits.flatMap((v) => {
    const outcome = choices[v.id] ?? v.suggested;
    return outcome ? [{ id: v.id, outcome }] : [];
  });
}

export default function OpenVisitsList({
  visits,
  choices,
  showDate = false,
  onChange,
}: {
  visits: OpenVisit[];
  choices: VisitChoices;
  showDate?: boolean;
  onChange: (choices: VisitChoices) => void;
}) {
  return (
    <ul className="border border-gray-200 rounded-lg divide-y divide-gray-100 max-h-72 overflow-y-auto">
      {visits.map((v) => {
        const value = choices[v.id] ?? v.suggested ?? "";
        return (
          <li key={v.id} className="flex items-center justify-between gap-3 px-3 py-2">
            <div className="min-w-0">
              <p className="text-sm font-medium text-gray-900 truncate">{v.patientName}</p>
              <p className="text-xs text-gray-500">
                {[
                  showDate && formatCalendarDate(v.date),
                  APPOINTMENT_STATUS[v.status].label,
                  v.paid && "Con cobro",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            <select
              value={value}
              aria-label={`Cómo terminó la visita de ${v.patientName}`}
              onChange={(e) =>
                onChange({ ...choices, [v.id]: e.target.value as VisitOutcome | "" })
              }
              className={`shrink-0 border rounded-lg px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-teal ${
                value ? "border-gray-300 text-navy" : "border-amber-400 bg-amber-50 text-amber-800"
              }`}
            >
              {!v.suggested && <option value="">Elegir...</option>}
              {v.options.map((o) => (
                <option key={o} value={o}>
                  {OUTCOME_LABELS[o]}
                </option>
              ))}
            </select>
          </li>
        );
      })}
    </ul>
  );
}
