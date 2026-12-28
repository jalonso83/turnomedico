"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Loader2, Trash2, X } from "lucide-react";
import { dashboard, getToken } from "@/lib/api";

export default function DeletePatientModal({
  patientId,
  patientName,
  onClose,
  onDeleted,
}: {
  patientId: string;
  patientName: string;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [check, setCheck] = useState<{
    canDelete: boolean;
    reason: string | null;
    appointments: number;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const token = getToken();
    if (!token) return;
    dashboard
      .checkPatientDeletion(patientId, token)
      .then(setCheck)
      .catch((err) =>
        setError(err instanceof Error ? err.message : "No se pudo revisar el paciente")
      );
  }, [patientId]);

  const handleDelete = async () => {
    const token = getToken();
    if (!token) return;
    setDeleting(true);
    setError("");
    try {
      await dashboard.deletePatient(patientId, token);
      onDeleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo eliminar el paciente");
      setDeleting(false);
    }
  };

  const citas = check?.appointments ?? 0;

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <div role="dialog" aria-modal="true" className="bg-white rounded-xl shadow-xl p-6 w-full max-w-md">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-semibold text-navy flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-red-600" strokeWidth={1.5} />
            {check && !check.canDelete ? "No se puede eliminar" : "Eliminar paciente"}
          </h3>
          <button onClick={onClose} aria-label="Cerrar" className="text-gray-400 hover:text-gray-600">
            <X className="w-5 h-5" />
          </button>
        </div>

        {!check && !error && (
          <p className="text-sm text-gray-500 flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> Revisando si se puede eliminar…
          </p>
        )}

        {check && !check.canDelete && (
          <p className="text-sm text-gray-700">
            <strong>{patientName}</strong>: {check.reason}
          </p>
        )}

        {check?.canDelete && (
          <div className="text-sm text-gray-700 space-y-2">
            <p>
              Vas a eliminar a <strong>{patientName}</strong> de tu consultorio
              {citas > 0 && (
                <>
                  , junto con{" "}
                  <strong>
                    {citas === 1 ? "1 cita no atendida" : `${citas} citas no atendidas`}
                  </strong>
                </>
              )}
              .
            </p>
            <p className="font-medium text-red-700">Esto no se puede deshacer.</p>
          </div>
        )}

        {error && (
          <div className="mt-3 p-2.5 rounded-lg border border-red-300 bg-red-50 text-red-700 text-sm">
            {error}
          </div>
        )}

        <div className="flex gap-3 mt-5">
          <button
            onClick={onClose}
            className="flex-1 border border-gray-300 text-gray-700 py-2.5 rounded-lg text-sm font-medium hover:bg-gray-50"
          >
            {check?.canDelete ? "Cancelar" : "Cerrar"}
          </button>
          {check?.canDelete && (
            <button
              onClick={handleDelete}
              disabled={deleting}
              className="flex-1 inline-flex items-center justify-center gap-2 bg-red-600 text-white py-2.5 rounded-lg text-sm font-medium hover:bg-red-700 disabled:opacity-60"
            >
              {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
              Eliminar
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
