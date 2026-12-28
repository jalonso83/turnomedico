import type { PatientSort } from "@/lib/patient-list";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000/api/v1";

interface FetchOptions extends RequestInit {
  token?: string;
}

export async function api<T>(
  endpoint: string,
  options: FetchOptions = {}
): Promise<T> {
  const { token, headers, ...rest } = options;

  const send = (accessToken?: string) =>
    fetch(`${API_URL}${endpoint}`, {
      headers: {
        "Content-Type": "application/json",
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        ...(accessToken && getOffice() ? { "X-Consultorio": getOffice()! } : {}),
        ...headers,
      },
      ...rest,
    });

  let res = await send(token);

  // Un 401 con token significa que el token venció: se renueva y se repite.
  // Repetir es seguro incluso al guardar, porque el servidor rechazó la
  // petición antes de ejecutarla.
  if (res.status === 401 && token) {
    res = await send(await renewAccessToken(token));
    if (res.status === 401) expireSession();
  }

  if (!res.ok) {
    const error = await res.json().catch(() => ({ message: "Error del servidor" }));
    const msg = Array.isArray(error.message) ? error.message[0] : error.message;
    throw new Error(msg || `Error ${res.status}`);
  }

  const json = await res.json();
  // Unwrap { data, message } envelope if present
  return json.data !== undefined ? json.data : json;
}

// ── Token helpers ──────────────────────────────────────────────
export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("accessToken");
}

export function setTokens(accessToken: string, refreshToken: string): void {
  localStorage.setItem("accessToken", accessToken);
  localStorage.setItem("refreshToken", refreshToken);
}

export function clearTokens(): void {
  localStorage.removeItem("accessToken");
  localStorage.removeItem("refreshToken");
}

// ── Consultorio elegido (secretaria con varios médicos) ────────
const OFFICE_KEY = "turnomedico_consultorio";

/** Es por pestaña: puede tener un médico distinto abierto en cada una. */
export function getOffice(): string | null {
  if (typeof window === "undefined") return null;
  return sessionStorage.getItem(OFFICE_KEY);
}

/** El último que usó, para las pestañas nuevas. */
export function getLastOffice(): string | null {
  return localStorage.getItem(OFFICE_KEY);
}

export function setOffice(id: string): void {
  sessionStorage.setItem(OFFICE_KEY, id);
  localStorage.setItem(OFFICE_KEY, id);
}

export function clearOffice(): void {
  sessionStorage.removeItem(OFFICE_KEY);
}

// ── Renovación de la sesión ────────────────────────────────────
const RETURN_PATH_KEY = "turnomedico_volver_a";

/** La sesión terminó de verdad: ya se está enviando a la persona al login. */
export class SessionExpiredError extends Error {
  constructor() {
    super("Tu sesión venció. Inicia sesión de nuevo.");
    this.name = "SessionExpiredError";
  }
}

/** Página donde venció la sesión, o null si se llegó al login por otra vía. */
export function getReturnPath(): string | null {
  if (typeof window === "undefined") return null;
  return sessionStorage.getItem(RETURN_PATH_KEY);
}

export function clearReturnPath(): void {
  sessionStorage.removeItem(RETURN_PATH_KEY);
}

function expireSession(): never {
  clearTokens();
  // Varias peticiones pueden vencer a la vez: solo la primera redirige.
  if (window.location.pathname !== "/login") {
    sessionStorage.setItem(
      RETURN_PATH_KEY,
      window.location.pathname + window.location.search
    );
    window.location.replace("/login");
  }
  throw new SessionExpiredError();
}

let renewal: Promise<string> | null = null;

/** Las peticiones simultáneas de esta pestaña comparten una sola renovación. */
function renewAccessToken(expiredToken: string): Promise<string> {
  renewal ??= withRenewalLock(() => requestNewToken(expiredToken)).finally(() => {
    renewal = null;
  });
  return renewal;
}

/** Las pestañas se turnan, para que dos no renueven con el mismo token. */
async function withRenewalLock(task: () => Promise<string>): Promise<string> {
  if (!navigator.locks) return task();
  return await navigator.locks.request("turnomedico-renovar-sesion", task);
}

async function requestNewToken(expiredToken: string): Promise<string> {
  // Otra petición u otra pestaña pudo haber renovado mientras se esperaba.
  const current = getToken();
  if (current && current !== expiredToken) return current;

  const refreshToken = localStorage.getItem("refreshToken");
  if (!refreshToken) expireSession();

  const res = await fetch(`${API_URL}/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken }),
  });
  if (res.status === 400 || res.status === 401 || res.status === 403) {
    expireSession();
  }
  // Una caída del servidor no es una sesión vencida: no se saca a la persona.
  if (!res.ok) {
    throw new Error("No se pudo conectar con el servidor. Intenta de nuevo.");
  }

  const { data } = await res.json();
  // Si cerró sesión mientras se renovaba, no se le vuelve a abrir.
  if (localStorage.getItem("refreshToken") !== refreshToken) expireSession();
  setTokens(data.accessToken, data.refreshToken);
  return data.accessToken;
}

// ── Auth endpoints ─────────────────────────────────────────────
export const auth = {
  login: (email: string, password: string) =>
    api<{ accessToken: string; refreshToken: string }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),

  register: (data: {
    name: string;
    email: string;
    password: string;
    phone: string;
    specialty: string;
    city: string;
  }) =>
    api<{ accessToken: string; refreshToken: string }>("/auth/register", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  changePassword: (currentPassword: string, newPassword: string, token: string) =>
    api<{ accessToken: string; refreshToken: string }>("/auth/password", {
      method: "POST",
      body: JSON.stringify({ currentPassword, newPassword }),
      token,
    }),

  refresh: (refreshToken: string) =>
    api<{ accessToken: string; refreshToken: string }>("/auth/refresh", {
      method: "POST",
      body: JSON.stringify({ refreshToken }),
    }),
};

// ── Public endpoints ───────────────────────────────────────────
export const publicApi = {
  searchDoctors: (params: Record<string, string>) => {
    const query = new URLSearchParams(params).toString();
    return api(`/public/doctors?${query}`);
  },

  getDoctorProfile: (slug: string) =>
    api(`/public/doctors/${slug}`),

  getDoctorSlots: (slug: string, date: string) =>
    api(`/appointments/slots/${slug}?date=${date}`),

  bookAppointment: (
    slug: string,
    data: {
      patientName: string;
      patientPhone: string;
      /** Quién reserva, si la cita es para otra persona. */
      bookedByName?: string;
      date: string;
      reason: "CONSULTATION" | "RESULTS_DELIVERY";
    }
  ) =>
    api<{
      appointmentId: string;
      date: string;
      queuePosition: number | null;
      doctorStartTime: string | null;
      status: string;
      reason: "CONSULTATION" | "RESULTS_DELIVERY";
      doctorName: string;
      consultorioName: string | null;
    }>(`/appointments/book/${slug}`, {
      method: "POST",
      body: JSON.stringify(data),
    }),

  cancelAppointment: (id: string) =>
    api(`/appointments/${id}/cancel`, {
      method: "PUT",
    }),

  getInsurances: () =>
    api<Array<{ id: string; name: string; slug: string; shortName: string | null; logoUrl: string | null }>>("/public/insurances"),
};

// ── Dashboard endpoints (require auth) ─────────────────────────
/** Cita tal como la devuelve la agenda del dashboard. */
export interface MeData {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: "DOCTOR" | "SECRETARY" | "PLATFORM_ADMIN";
  canManageSchedule: boolean;
  /** La contraseña se la puso el médico al crear la cuenta. */
  passwordIsTemporary: boolean;
  /** Solo secretarias: consultorios donde trabaja e invitaciones por aceptar. */
  offices: Array<{ id: string; name: string; canManageSchedule: boolean }>;
  invitations: Array<{ id: string; officeName: string }>;
}

/** ATTENDED: atendida. LEFT: llegó y se fue sin consulta. */
export type VisitOutcome = "ATTENDED" | "LEFT" | "NO_SHOW";

/** Cita de hoy o de antes a la que nadie le puso un final. */
export interface OpenVisit {
  id: string;
  date: string;
  status: "PENDING" | "CONFIRMED" | "ARRIVED" | "IN_PROGRESS";
  patientName: string;
  paid: boolean;
  options: VisitOutcome[];
  /** null: hay que elegir. */
  suggested: VisitOutcome | null;
}

export interface PatientListItem {
  id: string;
  name: string;
  phone: string;
  totalAppointments: number;
  lastVisit: string | null;
  possibleDuplicate: string | null;
}

export interface StaffMember {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  /** PENDING: invitada, todavía no acepta. */
  status: "PENDING" | "ACTIVE" | "INACTIVE";
  isActive: boolean;
  canManageSchedule: boolean;
}

export interface AgendaAppointment {
  id: string;
  date: string;
  startTime: string | null;
  status: string;
  reason: string;
  /** null = la secretaria todavía no le ha asignado turno ni le ha avisado. */
  queuePosition: number | null;
  /** null = todavía no se le ha avisado por WhatsApp. */
  notifiedAt: string | null;
  notes: string | null;
  /** Quién reservó, si no fue el propio paciente. */
  bookedByName?: string | null;
  patient: { id: string; name: string; phone: string };
}

/** Tarifa pactada de un servicio con una ARS. */
export interface ServiceInsuranceTariff {
  insuranceId: string;
  name: string;
  shortName: string | null;
  /** Efectivo que pone el paciente. null = no configurado. */
  patientCopay: number | null;
  /** Aporte de la ARS. null = no configurado. */
  insuranceCoverage: number | null;
}

/** Servicio del catálogo del doctor. `price` es el precio sin seguro. */
export interface ServiceItem {
  id: string;
  name: string;
  description: string | null;
  price: number;
  currency: string;
  category: string | null;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  insurances: ServiceInsuranceTariff[];
}

export const dashboard = {
  // ── Tenant ────────────────────────────────────────────────
  getTenant: (token: string) =>
    api("/dashboard/tenant", { token }),

  updateTenant: (data: Record<string, unknown>, token: string) =>
    api("/dashboard/tenant", {
      method: "PUT",
      body: JSON.stringify(data),
      token,
    }),

  getTenantSettings: (token: string) =>
    api("/dashboard/tenant/settings", { token }),

  updateTenantSettings: (data: Record<string, unknown>, token: string) =>
    api("/dashboard/tenant/settings", {
      method: "PUT",
      body: JSON.stringify(data),
      token,
    }),

  // ── Appointments ──────────────────────────────────────────
  getTodayAgenda: (token: string) =>
    api("/dashboard/appointments/today", { token }),

  /** Agenda de cualquier día. Sirve para preparar días futuros. */
  getAgendaByDate: (date: string, token: string) =>
    api<{
      appointments: AgendaAppointment[];
      stats: Record<string, number>;
    }>(`/dashboard/appointments/by-date?date=${date}`, { token }),

  /** Asigna queuePosition 1..N en el orden recibido. */
  /**
   * Guarda la fila del día. Cada elemento va en el orden deseado y puede traer
   * el número que la secretaria escribió; sin número, el servidor le da el más
   * bajo que quede libre. Los turnos ya avisados nunca se tocan.
   */
  reorderQueue: (
    date: string,
    items: { id: string; queuePosition: number | null }[],
    token: string,
  ) =>
    api<{ appointments: AgendaAppointment[]; stats: Record<string, number> }>(
      "/dashboard/appointments/reorder",
      { method: "PUT", body: JSON.stringify({ date, items }), token },
    ),

  /** Confirma las pendientes y numera las que no tengan turno. */
  confirmDay: (date: string, token: string) =>
    api<{ date: string; numeradas: number; confirmadas: number }>(
      "/dashboard/appointments/confirm-day",
      { method: "POST", body: JSON.stringify({ date }), token },
    ),

  /** Disponibilidad de un día, autenticada (para agendar desde el dashboard). */
  getSlots: (date: string, token: string) =>
    api<{
      date: string;
      dayOpen: boolean;
      doctorStartTime: string | null;
      maxAppointments: number | null;
      takenCount: number;
      availableCount: number | null;
      reason?: "blocked" | "closed" | "full";
    }>(`/dashboard/appointments/slots?date=${date}`, { token }),

  /** Agenda una cita futura para un paciente que ya existe. Permite SEGUIMIENTO. */
  createAppointment: (
    data: {
      patientId: string;
      date: string;
      reason: "CONSULTATION" | "RESULTS_DELIVERY" | "FOLLOW_UP";
      parentAppointmentId?: string | null;
      notes?: string;
    },
    token: string,
  ) =>
    api<{ id: string; date: string; reason: string }>("/dashboard/appointments", {
      method: "POST",
      body: JSON.stringify(data),
      token,
    }),

  /** Deja constancia de que se le avisó el turno al paciente. */
  markNotified: (appointmentId: string, content: string, token: string) =>
    api<{ id: string; sentAt: string }>(
      `/dashboard/appointments/${appointmentId}/notified`,
      { method: "POST", body: JSON.stringify({ content }), token },
    ),

  updateAppointmentStatus: (id: string, status: string, token: string) =>
    api(`/dashboard/appointments/${id}/status`, {
      method: "PUT",
      body: JSON.stringify({ status }),
      token,
    }),

  /** Las de un día, o las de todos los días anteriores a hoy. */
  getOpenVisits: (token: string, date?: string) =>
    api<OpenVisit[]>(`/dashboard/appointments/open${date ? `?date=${date}` : ""}`, { token }),

  closeVisits: (visits: Array<{ id: string; outcome: VisitOutcome }>, token: string) =>
    api("/dashboard/appointments/close", {
      method: "POST",
      body: JSON.stringify({ visits }),
      token,
    }),

  createWalkIn: (
    data: {
      /** Paciente ya registrado que se eligió de la lista. */
      patientId?: string;
      patientName: string;
      patientPhone: string;
      notes?: string;
      reason?: "CONSULTATION" | "RESULTS_DELIVERY";
    },
    token: string,
  ) =>
    api("/dashboard/appointments/walk-in", {
      method: "POST",
      body: JSON.stringify(data),
      token,
    }),

  // ── Schedules ─────────────────────────────────────────────
  getSchedules: (token: string) =>
    api("/dashboard/schedules", { token }),

  updateSchedules: (schedules: unknown[], token: string) =>
    api("/dashboard/schedules", {
      method: "PUT",
      body: JSON.stringify({ schedules }),
      token,
    }),

  toggleAgenda: (token: string) =>
    api("/dashboard/tenant/agenda-toggle", {
      method: "PUT",
      token,
    }),

  getOverrides: (token: string, from?: string, to?: string) => {
    const params = new URLSearchParams();
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    const qs = params.toString();
    return api(`/dashboard/schedule-overrides${qs ? `?${qs}` : ""}`, { token });
  },

  createOverride: (data: { date: string; reason?: string }, token: string) =>
    api("/dashboard/schedule-overrides", {
      method: "POST",
      body: JSON.stringify(data),
      token,
    }),

  blockOverrideRange: (
    data: { from: string; to: string; reason?: string },
    token: string,
  ) =>
    api<Array<{ id: string; date: string; reason: string | null }>>(
      "/dashboard/schedule-overrides/range",
      {
        method: "POST",
        body: JSON.stringify(data),
        token,
      },
    ),

  deleteOverride: (id: string, token: string) =>
    api(`/dashboard/schedule-overrides/${id}`, {
      method: "DELETE",
      token,
    }),

  completeOnboarding: (
    data: {
      consultorioName: string;
      address: string;
      floor: string;
      reference: string;
      city: string;
      sector: string;
    },
    token: string
  ) =>
    api<{ slug: string }>("/dashboard/tenant/onboarding", {
      method: "PUT",
      body: JSON.stringify(data),
      token,
    }),

  // ── Patients ──────────────────────────────────────────────
  /**
   * Lista paginada. El backend siempre pagina (20 por defecto); antes el
   * frontend no mandaba `page` ni leía `total`, así que el doctor veía los
   * primeros 20 pacientes y ninguna señal de que hubiera más.
   */
  getPatients: (
    token: string,
    params: { search: string; page: number; limit: number; sort: PatientSort },
  ) => {
    const qs = new URLSearchParams({
      page: String(params.page),
      limit: String(params.limit),
      sort: params.sort,
    });
    if (params.search) qs.set("search", params.search);
    return api<{
      patients: PatientListItem[];
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    }>(`/dashboard/patients?${qs.toString()}`, { token });
  },

  getPatient: (id: string, token: string) =>
    api(`/dashboard/patients/${id}`, { token }),

  updatePatient: (id: string, data: Record<string, unknown>, token: string) =>
    api(`/dashboard/patients/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
      token,
    }),

  getPatientHistory: (id: string, token: string) =>
    api(`/dashboard/patients/${id}/history`, { token }),

  // ── Profile (legacy) ──────────────────────────────────────
  getProfile: (token: string) =>
    api("/dashboard/profile", { token }),

  // ── Stats ─────────────────────────────────────────────────
  getMyConsultationStats: (token: string) =>
    api<{
      averageConsultationTime: number;
      totalConsultations: number;
      minConsultationTime: number;
      maxConsultationTime: number;
      lastConsultationTime: number | null;
    }>("/smart-reminders/my-stats", { token }),

  // ── Medical Records (EMR — Plan Pro) ──────────────────────
  updateMedicalHistory: (
    patientId: string,
    data: Partial<{
      bloodType: string | null;
      allergies: string | null;
      chronicConditions: string | null;
      currentMedications: string | null;
      surgeries: string | null;
      familyHistory: string | null;
      address: string | null;
      cedula: string | null;
      dateOfBirth: string | null;
      gender: string | null;
    }>,
    token: string,
  ) =>
    api(`/dashboard/patients/${patientId}/medical-history`, {
      method: "PATCH",
      body: JSON.stringify(data),
      token,
    }),

  getPatientTimeline: (patientId: string, token: string) =>
    api<{
      timeline: Array<{
        appointmentId: string;
        date: string;
        status: string;
        reason: string;
        type: string;
        diagnosis: string | null;
        reasonText: string | null;
        plan: string | null;
        hasPrescription: boolean;
        hasVitals: boolean;
        vitalsSummary: { bp: string | null; hr: number | null; weight: number | null; temp: number | null } | null;
      }>;
    }>(`/dashboard/patients/${patientId}/timeline`, { token }),

  getMedicalRecord: (appointmentId: string, token: string) =>
    api<{
      appointment: {
        id: string;
        date: string;
        status: string;
        reason: string;
        queuePosition: number | null;
        patient: {
          id: string;
          name: string;
          phone: string;
          cedula: string | null;
          dateOfBirth: string | null;
          gender: string | null;
        };
      };
      antecedentes: {
        bloodType: string | null;
        allergies: string | null;
        chronicConditions: string | null;
        currentMedications: string | null;
        surgeries: string | null;
        familyHistory: string | null;
        insurance: string | null;
        isVip: boolean;
        notes: string | null;
      } | null;
      consultationNote: {
        subjective: string | null;
        objective: string | null;
        assessment: string | null;
        plan: string | null;
      } | null;
      vitalSigns: {
        bloodPressureSys: number | null;
        bloodPressureDia: number | null;
        heartRate: number | null;
        respiratoryRate: number | null;
        temperature: number | null;
        weight: number | null;
        height: number | null;
        oxygenSaturation: number | null;
      } | null;
      prescription: {
        items: Array<{
          drug: string;
          dose?: string;
          frequency?: string;
          duration?: string;
          instructions?: string;
        }> | null;
        notes: string | null;
      } | null;
    }>(`/dashboard/appointments/${appointmentId}/medical-record`, { token }),

  upsertConsultationNote: (
    appointmentId: string,
    data: Partial<{ subjective: string; objective: string; assessment: string; plan: string }>,
    token: string,
  ) =>
    api(`/dashboard/appointments/${appointmentId}/consultation-note`, {
      method: "PUT",
      body: JSON.stringify(data),
      token,
    }),

  upsertVitalSigns: (
    appointmentId: string,
    data: Partial<{
      bloodPressureSys: number | null;
      bloodPressureDia: number | null;
      heartRate: number | null;
      respiratoryRate: number | null;
      temperature: number | null;
      weight: number | null;
      height: number | null;
      oxygenSaturation: number | null;
    }>,
    token: string,
  ) =>
    api(`/dashboard/appointments/${appointmentId}/vital-signs`, {
      method: "PUT",
      body: JSON.stringify(data),
      token,
    }),

  upsertPrescription: (
    appointmentId: string,
    data: {
      items?: Array<{
        drug: string;
        dose?: string;
        frequency?: string;
        duration?: string;
        instructions?: string;
      }>;
      notes?: string;
    },
    token: string,
  ) =>
    api(`/dashboard/appointments/${appointmentId}/prescription`, {
      method: "PUT",
      body: JSON.stringify(data),
      token,
    }),

  // ── Pagos / Caja ──────────────────────────────────────────
  getPaymentContext: (appointmentId: string, token: string) =>
    api<{
      appointment: {
        id: string;
        reason: string;
        status: string;
        patient: { id: string; name: string };
      };
      fee: number | null;
      /** Tarifa normal de consulta, por si se quiere cobrar igual. */
      consultationFee: number | null;
      /** Por qué se propone esa tarifa (seguimiento gratis, etc). */
      feeReason: string | null;
      currency: string;
      insurances: Array<{
        id: string;
        name: string;
        shortName: string | null;
        patientCopay: number | null;
        insuranceCoverage: number | null;
      }>;
      /** Catálogo activo con la tarifa pactada de cada servicio por ARS. */
      services: Array<{
        id: string;
        name: string;
        price: number;
        category: string | null;
        insurances: Array<{
          insuranceId: string;
          patientCopay: number | null;
          insuranceCoverage: number | null;
        }>;
      }>;
      payment: {
        id: string;
        fee: number;
        cashAmount: number;
        insuranceId: string | null;
        insuranceAmount: number;
        isCourtesy: boolean;
        notes: string | null;
        items: Array<{
          id: string;
          kind: "CONSULTATION" | "SERVICE" | "OTHER";
          serviceId: string | null;
          description: string;
          unitPrice: number;
          quantity: number;
          cashAmount: number;
          insuranceAmount: number;
          sortOrder: number;
        }>;
      } | null;
    }>(`/dashboard/appointments/${appointmentId}/payment`, { token }),

  registerPayment: (
    appointmentId: string,
    data: {
      /** Líneas de la factura. Si vienen, el servidor calcula los totales con ellas. */
      items?: Array<{
        kind: "CONSULTATION" | "SERVICE" | "OTHER";
        serviceId?: string | null;
        description: string;
        unitPrice: number;
        quantity?: number;
        cashAmount: number;
        insuranceAmount?: number;
      }>;
      fee?: number;
      cashAmount?: number;
      insuranceId?: string | null;
      insuranceAmount?: number;
      isCourtesy?: boolean;
      notes?: string;
    },
    token: string,
  ) =>
    api(`/dashboard/appointments/${appointmentId}/payment`, {
      method: "POST",
      body: JSON.stringify(data),
      token,
    }),

  /** Facturación día por día en un rango, con totales del período. */
  getCashRange: (from: string, to: string, token: string) =>
    api<{
      from: string;
      to: string;
      days: Array<{
        date: string;
        cashTotal: number;
        insuranceTotal: number;
        consultationsTotal: number;
        servicesTotal: number;
        total: number;
        paidCount: number;
        courtesyCount: number;
        pendingCount: number;
        isClosed: boolean;
      }>;
      totals: {
        cashTotal: number;
        insuranceTotal: number;
        consultationsTotal: number;
        servicesTotal: number;
        total: number;
        diasConMovimiento: number;
        byInsurance: Array<{
          insuranceId: string;
          name: string;
          shortName: string | null;
          amount: number;
          count: number;
        }>;
      };
    }>(`/dashboard/cash/range?from=${from}&to=${to}`, { token }),

  /** Cierre de un día. `data` viene null si no está cerrado. */
  getCashClosing: (date: string, token: string) =>
    api<{
      id: string;
      date: string;
      cashExpected: number;
      cashCounted: number;
      difference: number;
      consultationsTotal: number;
      servicesTotal: number;
      insuranceTotal: number;
      closedAt: string;
      notes: string | null;
      closedBy: { id: string; name: string } | null;
    } | null>(`/dashboard/cash/closing?date=${date}`, { token }),

  /** Cierra la caja. Bloquea la edición de los cobros de ese día. Solo doctor. */
  closeCash: (
    data: {
      date: string;
      cashCounted: number;
      notes?: string;
      visits?: Array<{ id: string; outcome: VisitOutcome }>;
    },
    token: string,
  ) =>
    api<{ id: string; difference: number; pendingCount: number }>(
      "/dashboard/cash/closing",
      { method: "POST", body: JSON.stringify(data), token },
    ),

  /** Reabre un día cerrado. Solo doctor. */
  reopenCash: (id: string, token: string) =>
    api<{ date: string }>(`/dashboard/cash/closing/${id}`, { method: "DELETE", token }),

  getCashToday: (token: string, date?: string) => {
    const qs = date ? `?date=${date}` : "";
    return api<{
      date: string;
      cashTotal: number;
      insuranceTotal: number;
      total: number;
      consultationsTotal: number;
      servicesTotal: number;
      isClosed: boolean;
      closing: {
        id: string;
        cashCounted: number;
        difference: number;
        closedAt: string;
      } | null;
      paidCount: number;
      courtesyCount: number;
      pendingCount: number;
      byInsurance: Array<{
        insuranceId: string;
        name: string;
        shortName: string | null;
        amount: number;
        count: number;
      }>;
      pending: Array<{ appointmentId: string; patientName: string }>;
    }>(`/dashboard/cash/today${qs}`, { token });
  },

  // ── Usuario logueado (rol + permisos) ─────────────────────
  getMe: (token: string) =>
    api<MeData>("/dashboard/me", { token }),

  /** Solo la secretaria: sus propios datos. */
  updateMe: (data: { name: string; phone: string }, token: string) =>
    api<{ name: string; phone: string | null }>("/dashboard/me", {
      method: "PATCH",
      body: JSON.stringify(data),
      token,
    }),

  leaveOffice: (officeId: string, token: string) =>
    api(`/dashboard/me/offices/${officeId}`, { method: "DELETE", token }),

  // ── Staff / Secretarias (solo el doctor) ──────────────────
  getStaff: (token: string) => api<StaffMember[]>("/dashboard/staff", { token }),

  checkStaffEmail: (email: string, token: string) =>
    api<{ hasAccount: boolean }>(
      `/dashboard/staff/check-email?email=${encodeURIComponent(email)}`,
      { token },
    ),

  inviteStaff: (
    data: { email: string; canManageSchedule: boolean },
    token: string,
  ) =>
    api("/dashboard/staff/invitations", {
      method: "POST",
      body: JSON.stringify(data),
      token,
    }),

  acceptInvitation: (id: string, token: string) =>
    api<{ officeId: string }>(`/dashboard/me/invitations/${id}/accept`, {
      method: "POST",
      token,
    }),

  rejectInvitation: (id: string, token: string) =>
    api(`/dashboard/me/invitations/${id}`, { method: "DELETE", token }),

  createStaff: (
    data: {
      name: string;
      email: string;
      password: string;
      phone?: string;
      canManageSchedule?: boolean;
    },
    token: string,
  ) =>
    api("/dashboard/staff", {
      method: "POST",
      body: JSON.stringify(data),
      token,
    }),

  updateStaff: (
    id: string,
    data: {
      name?: string;
      phone?: string;
      canManageSchedule?: boolean;
      isActive?: boolean;
      password?: string;
    },
    token: string,
  ) =>
    api(`/dashboard/staff/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
      token,
    }),

  deleteStaff: (id: string, token: string) =>
    api(`/dashboard/staff/${id}`, { method: "DELETE", token }),

  // ── Catálogo de servicios ─────────────────────────────────────
  // Lectura: doctor y secretaria (ella los necesita para facturar).
  // Escritura: solo el doctor (los precios son configuración del negocio).
  getServices: (token: string, includeInactive = false) =>
    api<ServiceItem[]>(
      `/dashboard/services${includeInactive ? "?includeInactive=true" : ""}`,
      { token },
    ),

  createService: (
    data: {
      name: string;
      price: number;
      description?: string;
      category?: string;
      sortOrder?: number;
    },
    token: string,
  ) =>
    api<ServiceItem>("/dashboard/services", {
      method: "POST",
      body: JSON.stringify(data),
      token,
    }),

  updateService: (
    id: string,
    data: {
      name?: string;
      price?: number;
      description?: string;
      category?: string;
      isActive?: boolean;
      sortOrder?: number;
    },
    token: string,
  ) =>
    api<ServiceItem>(`/dashboard/services/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
      token,
    }),

  deleteService: (id: string, token: string) =>
    api<ServiceItem>(`/dashboard/services/${id}`, { method: "DELETE", token }),

  // Reemplaza TODAS las tarifas del servicio. Las ARS que no vengan en la
  // lista quedan sin tarifa, es decir, las paga completas el paciente.
  setServiceInsurances: (
    id: string,
    tariffs: Array<{
      insuranceId: string;
      patientCopay?: number | null;
      insuranceCoverage?: number | null;
    }>,
    token: string,
  ) =>
    api<ServiceItem>(`/dashboard/services/${id}/insurances`, {
      method: "PUT",
      body: JSON.stringify({ tariffs }),
      token,
    }),

  // ── Paciente: datos básicos NO clínicos (secretaria + doctor) ─
  getPatientBasic: (id: string, token: string) =>
    api<{
      id: string;
      tenantPatientId: string;
      name: string;
      phone: string;
      phoneEditable: boolean;
      samePhone: Array<{ id: string; name: string }>;
      email: string | null;
      cedula: string | null;
      dateOfBirth: string | null;
      gender: string | null;
      address: string | null;
      notes: string | null;
      isVip: boolean;
      insuranceId: string | null;
      insurance: { id: string; name: string; shortName: string | null } | null;
      insuranceLegacy: string | null;
      affiliateNumber: string | null;
      appointments: Array<{
        id: string;
        date: string;
        startTime: string | null;
        status: string;
        reason: string;
      }>;
    }>(`/dashboard/patients/${id}/basic`, { token }),

  updatePatientBasic: (
    id: string,
    data: Partial<{
      name: string;
      phone: string;
      cedula: string | null;
      dateOfBirth: string | null;
      gender: string | null;
      address: string | null;
      insuranceId: string | null;
      affiliateNumber: string | null;
      notes: string | null;
      isVip: boolean;
    }>,
    token: string,
  ) =>
    api(`/dashboard/patients/${id}/basic`, {
      method: "PATCH",
      body: JSON.stringify(data),
      token,
    }),

  getPatientsByPhone: (phone: string, token: string) =>
    api<Array<{ id: string; name: string }>>(
      `/dashboard/patients/by-phone?phone=${encodeURIComponent(phone)}`,
      { token }
    ),

  checkPatientDeletion: (id: string, token: string) =>
    api<{ canDelete: boolean; reason: string | null; appointments: number }>(
      `/dashboard/patients/${id}/deletion-check`,
      { token }
    ),

  deletePatient: (id: string, token: string) =>
    api(`/dashboard/patients/${id}`, { method: "DELETE", token }),
};
