"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import ChangePasswordModal from "@/components/ChangePasswordModal";
import { dashboard, getToken, MeData } from "@/lib/api";
import { useMe } from "@/lib/me-context";

type Office = MeData["offices"][number];

const cardClass = "bg-white rounded-xl border border-gray-200 p-6";
const inputClass =
  "w-full border border-gray-300 rounded-lg px-4 py-2.5 text-sm focus:ring-2 focus:ring-teal focus:border-teal outline-none disabled:bg-gray-100 disabled:text-gray-500";

/** Perfil de la secretaria. El del médico es /dashboard/perfil. */
export default function MiCuentaPage() {
  const { me, updateMe } = useMe();
  const [leaving, setLeaving] = useState<Office | null>(null);
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordChanged, setPasswordChanged] = useState(false);

  // El médico que llega aquí se redirige a su perfil desde el layout.
  if (me.role !== "SECRETARY") return null;

  return (
    <div className="max-w-2xl space-y-6">
      <h1 className="text-2xl font-bold text-navy">Mi perfil</h1>

      <MyDataForm me={me} onSaved={updateMe} />

      <section className={cardClass}>
        <h2 className="text-lg font-semibold text-navy">Médicos con los que trabajo</h2>
        {me.offices.length === 0 ? (
          <p className="text-sm text-gray-500 mt-2">
            No tienes ningún consultorio activo. Cuando un médico te invite, verás aquí la
            invitación.
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-gray-100">
            {me.offices.map((office) => (
              <li key={office.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-navy">{office.name}</p>
                  <p className="text-xs text-gray-500">
                    {office.canManageSchedule
                      ? "Puedes editar sus horarios"
                      : "No puedes editar sus horarios"}
                  </p>
                </div>
                <button
                  onClick={() => setLeaving(office)}
                  className="text-sm text-red-600 font-medium hover:underline"
                >
                  Dejar de trabajar aquí
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={`${cardClass} flex flex-wrap items-center justify-between gap-3`}>
        <div>
          <h2 className="text-lg font-semibold text-navy">Contraseña</h2>
          <p role="status" className="text-sm text-gray-500">
            {passwordChanged ? "Contraseña cambiada" : "Es la misma para todos tus médicos."}
          </p>
        </div>
        <button
          onClick={() => setChangingPassword(true)}
          className="px-4 py-2.5 border border-navy text-navy rounded-lg text-sm font-semibold hover:bg-gray-50"
        >
          Cambiar mi contraseña
        </button>
      </section>

      {leaving && <LeaveOfficeModal office={leaving} onClose={() => setLeaving(null)} />}
      {changingPassword && (
        <ChangePasswordModal
          onClose={() => setChangingPassword(false)}
          onChanged={() => {
            setChangingPassword(false);
            setPasswordChanged(true);
            updateMe({ passwordIsTemporary: false });
          }}
        />
      )}
    </div>
  );
}

function MyDataForm({ me, onSaved }: { me: MeData; onSaved: (data: Partial<MeData>) => void }) {
  const [name, setName] = useState(me.name);
  const [phone, setPhone] = useState(me.phone ?? "");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = getToken();
    if (!token) return;
    setSaving(true);
    setSaved(false);
    setError("");
    try {
      const data = await dashboard.updateMe({ name, phone }, token);
      setName(data.name);
      setPhone(data.phone ?? "");
      onSaved(data);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron guardar tus datos");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className={cardClass}>
      <h2 className="text-lg font-semibold text-navy mb-4">Mis datos</h2>
      <div className="space-y-4">
        <div>
          <label htmlFor="me-name" className="block text-sm font-medium text-gray-700 mb-1">
            Nombre
          </label>
          <input
            id="me-name"
            value={name}
            maxLength={200}
            autoComplete="name"
            onChange={(e) => {
              setName(e.target.value);
              setSaved(false);
            }}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="me-phone" className="block text-sm font-medium text-gray-700 mb-1">
            Teléfono
          </label>
          <input
            id="me-phone"
            type="tel"
            value={phone}
            maxLength={20}
            autoComplete="tel"
            placeholder="809-555-1234"
            onChange={(e) => {
              setPhone(e.target.value);
              setSaved(false);
            }}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="me-email" className="block text-sm font-medium text-gray-700 mb-1">
            Correo electrónico
          </label>
          <input id="me-email" value={me.email} disabled className={inputClass} />
          <p className="text-xs text-gray-500 mt-1">Con este correo inicias sesión. No se puede cambiar.</p>
        </div>
      </div>
      <p className="text-xs text-gray-500 mt-4">
        Los médicos con los que trabajas ven tu nombre, tu teléfono y tu correo.
      </p>
      <div className="flex items-center gap-3 mt-4">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-navy text-white rounded-lg text-sm font-semibold hover:bg-navy-dark disabled:opacity-60"
        >
          {saving && <Loader2 className="w-4 h-4 animate-spin" />}
          Guardar mis datos
        </button>
        {saved && <p role="status" className="text-sm text-teal">Datos guardados</p>}
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      </div>
    </form>
  );
}

function LeaveOfficeModal({ office, onClose }: { office: Office; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const handleLeave = async () => {
    const token = getToken();
    if (!token) return;
    setBusy(true);
    setError("");
    try {
      await dashboard.leaveOffice(office.id, token);
      // Se recarga todo: no debe quedar en pantalla nada de ese consultorio.
      window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo completar");
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="leave-title" className="bg-white rounded-xl shadow-xl p-6 w-full max-w-md">
        <h3 id="leave-title" className="text-lg font-semibold text-navy">
          ¿Dejar de trabajar con {office.name}?
        </h3>
        <p className="text-sm text-gray-600 mt-2">
          Perderás de inmediato el acceso a su agenda, sus pacientes y su caja. Los cobros y
          registros que hiciste se conservan.
        </p>
        <p className="text-sm text-gray-600 mt-2">
          Para volver, el médico tendrá que activarte de nuevo.
        </p>
        {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
        <div className="flex gap-3 mt-5">
          <button
            onClick={onClose}
            disabled={busy}
            className="flex-1 px-4 py-2.5 border border-navy text-navy rounded-lg text-sm font-semibold hover:bg-gray-50"
          >
            Cancelar
          </button>
          <button
            onClick={handleLeave}
            disabled={busy}
            className="flex-1 px-4 py-2.5 bg-red-600 text-white rounded-lg text-sm font-semibold hover:bg-red-700 disabled:opacity-60"
          >
            Sí, dejar de trabajar aquí
          </button>
        </div>
      </div>
    </div>
  );
}
