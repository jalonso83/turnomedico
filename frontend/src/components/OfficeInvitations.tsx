"use client";

import { useState } from "react";
import { Mail } from "lucide-react";
import ChangePasswordModal from "@/components/ChangePasswordModal";
import { dashboard, getToken, MeData } from "@/lib/api";

/** Invitaciones de otros médicos, para que la secretaria las acepte o rechace. */
export default function OfficeInvitations({
  me,
  onAnswered,
}: {
  me: MeData;
  onAnswered: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Invitación que espera a que cambie la contraseña temporal.
  const [waitingPassword, setWaitingPassword] = useState<string | null>(null);

  const answer = async (id: string, accept: boolean) => {
    const token = getToken();
    if (!token) return;
    setBusy(true);
    setError("");
    try {
      if (accept) await dashboard.acceptInvitation(id, token);
      else await dashboard.rejectInvitation(id, token);
      onAnswered();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo responder la invitación");
      setBusy(false);
    }
  };

  return (
    <div className="no-print space-y-3 mb-6">
      {me.invitations.map((inv) => (
        <div
          key={inv.id}
          className="bg-white border border-teal/40 rounded-xl p-4 flex flex-wrap items-center gap-3"
        >
          <Mail className="w-5 h-5 text-teal" strokeWidth={1.5} />
          <p className="flex-1 min-w-56 text-sm text-gray-700">
            <span className="font-semibold text-navy">{inv.officeName}</span> te invita a trabajar
            en su consultorio.
          </p>
          <button
            disabled={busy}
            onClick={() => answer(inv.id, false)}
            className="px-4 py-2 border border-gray-300 text-gray-600 rounded-lg text-sm font-medium hover:bg-gray-50 disabled:opacity-60"
          >
            Rechazar
          </button>
          <button
            disabled={busy}
            onClick={() =>
              me.passwordIsTemporary ? setWaitingPassword(inv.id) : answer(inv.id, true)
            }
            className="px-4 py-2 bg-navy text-white rounded-lg text-sm font-semibold hover:bg-navy-dark disabled:opacity-60"
          >
            Aceptar
          </button>
        </div>
      ))}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

      {waitingPassword && (
        <ChangePasswordModal
          reason="Vas a trabajar con más de un médico. Antes de aceptar, pon una contraseña que solo tú sepas."
          onClose={() => setWaitingPassword(null)}
          onChanged={() => {
            const id = waitingPassword;
            setWaitingPassword(null);
            answer(id, true);
          }}
        />
      )}
    </div>
  );
}
