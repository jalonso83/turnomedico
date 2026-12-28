"use client";

import { useState } from "react";
import { Loader2, X } from "lucide-react";
import { auth, getToken, setTokens } from "@/lib/api";

const FIELDS = [
  { key: "current", label: "Contraseña actual", autoComplete: "current-password" },
  { key: "next", label: "Contraseña nueva (mínimo 8 caracteres)", autoComplete: "new-password" },
  { key: "repeat", label: "Repite la contraseña nueva", autoComplete: "new-password" },
] as const;

export default function ChangePasswordModal({
  reason,
  onClose,
  onChanged,
}: {
  /** Por qué se le pide, si no la abrió por su cuenta. */
  reason?: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [values, setValues] = useState({ current: "", next: "", repeat: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = getToken();
    if (!token) return;
    if (values.next.length < 8) {
      setError("La contraseña nueva debe tener al menos 8 caracteres");
      return;
    }
    if (values.next !== values.repeat) {
      setError("Las contraseñas nuevas no coinciden");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const tokens = await auth.changePassword(values.current, values.next, token);
      setTokens(tokens.accessToken, tokens.refreshToken);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cambiar la contraseña");
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <form
        role="dialog"
        aria-modal="true"
        onSubmit={handleSubmit}
        className="bg-white rounded-xl shadow-xl p-6 w-full max-w-md"
      >
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-semibold text-navy">Cambiar contraseña</h3>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="text-gray-400 hover:text-gray-600">
            <X className="w-5 h-5" />
          </button>
        </div>
        {reason && <p className="text-sm text-gray-600 mb-4">{reason}</p>}
        <div className="space-y-3">
          {FIELDS.map((f) => (
            <div key={f.key}>
              <label htmlFor={`password-${f.key}`} className="block text-sm font-medium text-gray-700 mb-1">
                {f.label}
              </label>
              <input
                id={`password-${f.key}`}
                type="password"
                autoComplete={f.autoComplete}
                value={values[f.key]}
                onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                className="w-full border border-gray-300 rounded-lg px-4 py-2.5 text-sm focus:ring-2 focus:ring-teal focus:border-teal outline-none"
              />
            </div>
          ))}
        </div>
        {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
        <div className="flex gap-3 mt-5">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 px-4 py-2.5 border border-navy text-navy rounded-lg text-sm font-semibold hover:bg-gray-50 transition-colors"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-navy text-white rounded-lg text-sm font-semibold hover:bg-navy-dark transition-colors disabled:opacity-60"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            Guardar contraseña
          </button>
        </div>
      </form>
    </div>
  );
}
