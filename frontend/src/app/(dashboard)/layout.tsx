"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useState, useEffect } from "react";
import {
  clearOffice,
  clearReturnPath,
  clearTokens,
  dashboard,
  getLastOffice,
  getOffice,
  getToken,
  MeData,
  SessionExpiredError,
  setOffice,
} from "@/lib/api";
import { clearPatientListQuery } from "@/lib/patient-list";
import { MeContext } from "@/lib/me-context";
import ChangePasswordModal from "@/components/ChangePasswordModal";
import OfficeInvitations from "@/components/OfficeInvitations";
import {
  Calendar,
  Users,
  Clock,
  UserCircle,
  Settings,
  LogOut,
  Activity,
  Banknote,
  ClipboardList,
  ListOrdered,
  KeyRound,
  Loader2,
} from "lucide-react";

type NavVisibility = true | false | "schedule" | "only";

const SECRETARY_PROFILE = "/dashboard/mi-cuenta";

const ALL_NAV_ITEMS: {
  href: string;
  label: string;
  icon: typeof Calendar;
  secretary: NavVisibility;
}[] = [
  { href: "/dashboard", label: "Agenda del día", icon: Calendar, secretary: true },
  { href: "/dashboard/turnos", label: "Turnos", icon: ListOrdered, secretary: true },
  { href: "/dashboard/caja", label: "Caja", icon: Banknote, secretary: true },
  { href: "/dashboard/pacientes", label: "Pacientes", icon: Users, secretary: true },
  { href: "/dashboard/horarios", label: "Horarios", icon: Clock, secretary: "schedule" },
  { href: "/dashboard/servicios", label: "Servicios", icon: ClipboardList, secretary: false },
  { href: "/dashboard/perfil", label: "Mi perfil", icon: UserCircle, secretary: false },
  { href: SECRETARY_PROFILE, label: "Mi perfil", icon: UserCircle, secretary: "only" },
  { href: "/dashboard/configuracion", label: "Configuración", icon: Settings, secretary: false },
];

/** Rutas que la secretaria PUEDE abrir (todo lo demás se redirige a /dashboard). */
function secretaryCanAccess(pathname: string, canManageSchedule: boolean): boolean {
  if (pathname === "/dashboard") return true; // agenda del día (lista)
  if (pathname === SECRETARY_PROFILE) return true;
  if (pathname.startsWith("/dashboard/turnos")) return true;
  if (pathname.startsWith("/dashboard/caja")) return true;
  if (pathname.startsWith("/dashboard/pacientes")) return true;
  if (pathname.startsWith("/dashboard/horarios")) return canManageSchedule;
  // /dashboard/agenda/[id] (clínico), /servicios (precios), /perfil,
  // /configuracion → bloqueado. La secretaria lee el catálogo al facturar,
  // pero no lo edita.
  return false;
}

interface TenantData {
  tenant: { name: string; slug: string };
  doctorProfile?: { specialty: string; agendaActive: boolean } | null;
}

/** El de esta pestaña, si no el último que usó, si no el primero. */
function chooseOffice(offices: MeData["offices"]) {
  return (
    offices.find((o) => o.id === getOffice()) ??
    offices.find((o) => o.id === getLastOffice()) ??
    offices[0] ??
    null
  );
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [tenant, setTenant] = useState<TenantData | null>(null);
  const [me, setMe] = useState<MeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [office, setCurrentOffice] = useState<MeData["offices"][number] | null>(null);
  const [changingPassword, setChangingPassword] = useState(false);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      router.push("/login");
      return;
    }

    dashboard
      .getMe(token)
      .then(async (meData) => {
        if (meData.role === "SECRETARY") {
          // Queda elegido ANTES de mostrar la página, para que todo lo que
          // esta pida sea ya de ese consultorio.
          const chosen = chooseOffice(meData.offices);
          if (chosen) setOffice(chosen.id);
          else clearOffice();
          setCurrentOffice(chosen);
          setMe(meData);
          if (!chosen) return;
        } else {
          clearOffice();
          setMe(meData);
        }
        setTenant((await dashboard.getTenant(token)) as TenantData);
      })
      .catch((err) => {
        // Si la sesión venció, api() ya está enviando al login. Cualquier otra
        // falla (servidor caído, sin internet) no debe cerrar la sesión.
        if (!(err instanceof SessionExpiredError)) setLoadFailed(true);
      })
      .finally(() => setLoading(false));
  }, [router]);

  // Gating de rutas para la secretaria
  useEffect(() => {
    if (!me) return;
    if (me.role !== "SECRETARY") {
      if (pathname === SECRETARY_PROFILE) router.replace("/dashboard/perfil");
      return;
    }
    if (!secretaryCanAccess(pathname, office?.canManageSchedule ?? false)) {
      router.replace("/dashboard");
    }
  }, [me, office, pathname, router]);

  const handleLogout = () => {
    clearTokens();
    clearOffice();
    clearReturnPath();
    clearPatientListQuery();
    router.push("/login");
  };

  // Se recarga todo: no debe quedar en pantalla nada del otro consultorio.
  const handleOfficeChange = (id: string) => {
    setOffice(id);
    clearPatientListQuery();
    window.location.assign("/dashboard");
  };

  const isSecretary = me?.role === "SECRETARY";
  const withoutOffice = isSecretary && !office;

  const navItems = ALL_NAV_ITEMS.filter((item) => {
    if (item.secretary === "only") return isSecretary;
    if (!isSecretary) return true;
    if (withoutOffice) return false;
    if (item.secretary === true) return true;
    if (item.secretary === "schedule") return office?.canManageSchedule ?? false;
    return false;
  });

  const userName = me?.name || tenant?.tenant?.name || "";
  const roleLabel = isSecretary ? "Secretaria" : tenant?.doctorProfile?.specialty || "";
  const agendaActive = tenant?.doctorProfile?.agendaActive ?? false;

  return (
    <div className="min-h-full flex">
      {/* Sidebar */}
      {/* no-print: al imprimir una receta no debe salir el menu del sistema */}
      <aside className="no-print w-64 bg-white border-r border-gray-200 flex flex-col">
        {/* Logo */}
        <div className="p-4 border-b border-gray-200">
          <Link href="/dashboard" className="flex items-center gap-2">
            <Image
              src="/logo.png"
              alt="TurnoMedico"
              width={160}
              height={48}
              className="h-12 w-auto"
            />
          </Link>
          <p className="text-xs text-gray-500 mt-1">
            {isSecretary ? "Panel de recepción" : "Panel del consultorio"}
          </p>
        </div>

        {/* Navigation */}
        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors ${
                  isActive
                    ? "bg-teal/10 text-navy font-semibold border-l-[3px] border-teal"
                    : "text-gray-600 hover:bg-gray-50"
                }`}
              >
                <Icon className={`w-5 h-5 ${isActive ? "text-teal" : "text-gray-400"}`} strokeWidth={1.5} />
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* Logout */}
        <div className="p-3 border-t border-gray-200">
          <button
            onClick={() => setChangingPassword(true)}
            className="flex items-center gap-3 w-full text-left text-sm text-gray-500 hover:text-navy px-3 py-2.5 rounded-lg hover:bg-gray-50 transition-colors"
          >
            <KeyRound className="w-5 h-5" strokeWidth={1.5} />
            Cambiar contraseña
          </button>
          <button
            onClick={handleLogout}
            className="flex items-center gap-3 w-full text-left text-sm text-gray-500 hover:text-red-600 px-3 py-2.5 rounded-lg hover:bg-red-50 transition-colors"
          >
            <LogOut className="w-5 h-5" strokeWidth={1.5} />
            Cerrar sesión
          </button>
        </div>
      </aside>

      {/* Main content area */}
      <div className="flex-1 flex flex-col bg-gray-50">
        {/* Top bar */}
        <header className="no-print bg-white border-b border-gray-200 px-6 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            {loading ? (
              <>
                <div className="h-4 w-36 bg-gray-200 rounded animate-pulse" />
                <div className="h-3 w-20 bg-gray-200 rounded animate-pulse" />
              </>
            ) : (
              <>
                <p className="text-sm font-semibold text-navy">{userName}</p>
                <span className="text-xs text-gray-500">{roleLabel}</span>
              </>
            )}
          </div>
          <div className="flex items-center gap-3">
            {me && office && me.offices.length > 1 && (
              <label className="flex items-center gap-2 text-sm text-gray-600">
                Atendiendo a
                <select
                  value={office.id}
                  onChange={(e) => handleOfficeChange(e.target.value)}
                  className="border border-teal bg-teal/5 text-navy font-semibold rounded-lg px-3 py-1.5 text-sm focus:ring-2 focus:ring-teal outline-none"
                >
                  {me.offices.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {loading ? (
              <div className="h-6 w-28 bg-gray-200 rounded-full animate-pulse" />
            ) : withoutOffice ? null : (
              <span
                className={`inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1 rounded-full ${
                  agendaActive
                    ? "bg-teal/10 text-teal"
                    : "bg-gray-100 text-gray-500"
                }`}
              >
                <Activity className="w-3.5 h-3.5" strokeWidth={2} />
                {agendaActive ? "Agenda activa" : "Agenda inactiva"}
              </span>
            )}
          </div>
        </header>

        {/* Page content */}
        <main className="area-imprimible flex-1 p-6">
          {me && me.invitations.length > 0 && (
            <OfficeInvitations me={me} onAnswered={() => window.location.reload()} />
          )}
          {isSecretary && me?.passwordIsTemporary && me.invitations.length === 0 && (
            <div className="no-print mb-6 p-3 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 text-sm flex flex-wrap items-center justify-between gap-2">
              Tu contraseña la puso el médico que creó tu cuenta. Cámbiala por una que solo tú sepas.
              <button onClick={() => setChangingPassword(true)} className="font-semibold underline">
                Cambiar ahora
              </button>
            </div>
          )}
          {loadFailed ? (
            <div className="max-w-md mx-auto mt-16 text-center">
              <p className="font-semibold text-navy">No se pudo conectar con el servidor</p>
              <p className="text-sm text-gray-500 mt-1">
                Tu sesión sigue abierta. Revisa tu conexión e intenta de nuevo.
              </p>
              <button
                onClick={() => window.location.reload()}
                className="mt-4 px-4 py-2 bg-navy text-white rounded-lg text-sm font-semibold hover:bg-navy-dark transition-colors"
              >
                Reintentar
              </button>
            </div>
          ) : !me ? (
            <div role="status" aria-label="Cargando" className="flex justify-center py-24">
              <Loader2 className="w-6 h-6 text-teal animate-spin" />
            </div>
          ) : withoutOffice && pathname !== SECRETARY_PROFILE ? (
            <div className="max-w-md mx-auto mt-16 text-center">
              <p className="font-semibold text-navy">No tienes ningún consultorio activo</p>
              <p className="text-sm text-gray-500 mt-1">
                Cuando un médico te invite, verás aquí la invitación para aceptarla.
              </p>
            </div>
          ) : (
            <MeContext value={{ me, updateMe: (data) => setMe((prev) => prev && { ...prev, ...data }) }}>
              {children}
            </MeContext>
          )}
        </main>
      </div>
      {changingPassword && (
        <ChangePasswordModal
          onClose={() => setChangingPassword(false)}
          onChanged={() => {
            setChangingPassword(false);
            setMe((prev) => prev && { ...prev, passwordIsTemporary: false });
          }}
        />
      )}
    </div>
  );
}
