"use client";

import { useCallback, useEffect, useState } from "react";
import { ClipboardList, Loader2 } from "lucide-react";
import OpenVisitsList, { chosenVisits, VisitChoices } from "@/components/OpenVisitsList";
import { dashboard, getToken, OpenVisit } from "@/lib/api";

/** Aviso en la agenda: visitas de días anteriores que nadie cerró. */
export default function OpenVisitsNotice() {
  const [visits, setVisits] = useState<OpenVisit[]>([]);
  const [choices, setChoices] = useState<VisitChoices>({});
  const [reviewing, setReviewing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    const list = await dashboard.getOpenVisits(token);
    setVisits(list);
    setChoices({});
    if (list.length === 0) setReviewing(false);
  }, []);

  useEffect(() => {
    // Si falla, la agenda sigue sirviendo sin el aviso.
    load().catch(() => {});
  }, [load]);

  if (visits.length === 0) return null;

  const chosen = chosenVisits(visits, choices);

  const handleSave = async () => {
    const token = getToken();
    if (!token) return;
    setSaving(true);
    setError("");
    try {
      await dashboard.closeVisits(chosen, token);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron cerrar las visitas");
      load().catch(() => {});
    } finally {
      setSaving(false);
    }
  };

  const count = visits.length === 1 ? "1 visita" : `${visits.length} visitas`;

  return (
    <>
      <div className="mb-4 p-3 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 text-sm flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2">
          <ClipboardList className="w-4 h-4 shrink-0" strokeWidth={1.5} />
          {visits.length === 1 ? "Quedó" : "Quedaron"} {count} sin cerrar de días anteriores.
        </span>
        <button onClick={() => setReviewing(true)} className="font-semibold underline">
          Revisar
        </button>
      </div>

      {reviewing && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="open-visits-title"
            className="bg-white rounded-xl shadow-xl p-6 w-full max-w-lg max-h-[90vh] overflow-y-auto"
          >
            <h3 id="open-visits-title" className="text-lg font-semibold text-navy">
              Visitas sin cerrar
            </h3>
            <p className="text-sm text-gray-500 mt-1 mb-4">
              Revisa cómo terminó cada una antes de guardar: después no se puede cambiar.
            </p>
            <OpenVisitsList visits={visits} choices={choices} showDate onChange={setChoices} />
            {chosen.length < visits.length && (
              <p className="mt-3 text-xs text-gray-500">
                Las que dejes en «Elegir...» seguirán abiertas.
              </p>
            )}
            {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
            <div className="flex gap-3 mt-5">
              <button
                onClick={() => setReviewing(false)}
                disabled={saving}
                className="flex-1 border border-gray-300 text-gray-700 py-2.5 rounded-lg text-sm font-medium hover:bg-gray-50"
              >
                Ahora no
              </button>
              <button
                onClick={handleSave}
                disabled={saving || chosen.length === 0}
                className="flex-1 bg-navy text-white py-2.5 rounded-lg text-sm font-medium hover:bg-navy-dark disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                Cerrar {chosen.length === 1 ? "1 visita" : `${chosen.length} visitas`}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
