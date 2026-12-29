"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import FollowUpModal from "@/components/FollowUpModal";
import PrescriptionPrint, { PrescriptionDoctor } from "@/components/PrescriptionPrint";
import {
  ChevronLeft,
  ClipboardList,
  Activity,
  Pill,
  Loader2,
  Save,
  Printer,
  Plus,
  Trash2,
  AlertCircle,
  User,
  ShieldAlert,
  Heart,
  Stethoscope,
  FileText,
  Phone,
  Cake,
  IdCard,
  CalendarPlus,
  Lock,
  Pencil,
  Check,
} from "lucide-react";
import { getToken, dashboard } from "@/lib/api";
import { ageFromBirthDate, formatCalendarDate, isPastDay } from "@/lib/dates";
import { getPatientListPath } from "@/lib/patient-list";

type Tab = "nota" | "vitales" | "receta";

/** Las tres cosas que se guardan por separado dentro de la consulta. */
type Seccion = "soap" | "vitals" | "rx";

/** Para poder llevar al médico a la pestaña donde está el dato que falló. */
const TAB_DE_SECCION: Record<Seccion, Tab> = {
  soap: "nota",
  vitals: "vitales",
  rx: "receta",
};

interface MedicalRecord {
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
}

interface RxItem {
  drug: string;
  dose: string;
  frequency: string;
  duration: string;
  instructions: string;
}

const emptyRxItem = (): RxItem => ({
  drug: "",
  dose: "",
  frequency: "",
  duration: "",
  instructions: "",
});

function calcBmi(weight: string, height: string): { bmi: number; label: string; color: string } | null {
  const w = parseFloat(weight);
  const h = parseFloat(height);
  if (!w || !h || h <= 0) return null;
  const bmi = w / (h / 100) ** 2;
  let label = "";
  let color = "";
  if (bmi < 18.5) { label = "Bajo peso"; color = "text-blue-600"; }
  else if (bmi < 25) { label = "Normal"; color = "text-teal"; }
  else if (bmi < 30) { label = "Sobrepeso"; color = "text-amber-600"; }
  else { label = "Obesidad"; color = "text-red-600"; }
  return { bmi: Math.round(bmi * 10) / 10, label, color };
}

async function loadPrescriptionDoctor(token: string): Promise<PrescriptionDoctor> {
  const { tenant, doctorProfile, user } = (await dashboard.getTenant(token)) as {
    tenant: { name: string };
    doctorProfile: Omit<PrescriptionDoctor, "name"> | null;
    user: { name: string } | null;
  };
  if (!doctorProfile) throw new Error("Completa tu perfil para imprimir recetas");
  return { ...doctorProfile, name: user?.name || tenant.name };
}

export default function AtenderCitaPage() {
  const params = useParams();
  const router = useRouter();
  const from = useSearchParams().get("desde");
  const appointmentId = params.id as string;

  const [tab, setTab] = useState<Tab>("nota");
  const [record, setRecord] = useState<MedicalRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // Una consulta completada de otro día abre en solo lectura: como aquí todo se
  // guarda solo, una tecla por accidente cambiaría el expediente.
  const [correcting, setCorrecting] = useState(false);
  const [finishing, setFinishing] = useState(false);

  // SOAP form
  const [soap, setSoap] = useState({ subjective: "", objective: "", assessment: "", plan: "" });
  const [savingSoap, setSavingSoap] = useState(false);
  const [soapMsg, setSoapMsg] = useState("");

  // Vitals form (string state for easy controlled inputs)
  const [vitals, setVitals] = useState({
    bloodPressureSys: "", bloodPressureDia: "", heartRate: "", respiratoryRate: "",
    temperature: "", weight: "", height: "", oxygenSaturation: "",
  });
  const [savingVitals, setSavingVitals] = useState(false);
  const [vitalsMsg, setVitalsMsg] = useState("");

  // Rx form
  const [rxItems, setRxItems] = useState<RxItem[]>([]);
  const [rxNotes, setRxNotes] = useState("");
  const [savingRx, setSavingRx] = useState(false);
  const [rxMsg, setRxMsg] = useState("");
  const [doctor, setDoctor] = useState<PrescriptionDoctor | null>(null);
  const [showFollowUp, setShowFollowUp] = useState(false);
  const [followUpMsg, setFollowUpMsg] = useState("");

  // Refs para autosave (evitan closures obsoletos al guardar al salir / cambiar tab)
  const mountedRef = useRef(true);
  const hydratedRef = useRef(false);
  const dirtyRef = useRef({ soap: false, vitals: false, rx: false });
  const soapRef = useRef(soap);
  const vitalsRef = useRef(vitals);
  const rxItemsRef = useRef(rxItems);
  const rxNotesRef = useRef(rxNotes);
  useEffect(() => { soapRef.current = soap; }, [soap]);
  useEffect(() => { vitalsRef.current = vitals; }, [vitals]);
  useEffect(() => { rxItemsRef.current = rxItems; }, [rxItems]);
  useEffect(() => { rxNotesRef.current = rxNotes; }, [rxNotes]);

  const fetchRecord = useCallback(async () => {
    const token = getToken();
    if (!token) { router.push("/login"); return; }
    try {
      const data = await dashboard.getMedicalRecord(appointmentId, token);
      setRecord(data);
      // hidrate forms
      setSoap({
        subjective: data.consultationNote?.subjective ?? "",
        objective: data.consultationNote?.objective ?? "",
        assessment: data.consultationNote?.assessment ?? "",
        plan: data.consultationNote?.plan ?? "",
      });
      setVitals({
        bloodPressureSys: data.vitalSigns?.bloodPressureSys?.toString() ?? "",
        bloodPressureDia: data.vitalSigns?.bloodPressureDia?.toString() ?? "",
        heartRate: data.vitalSigns?.heartRate?.toString() ?? "",
        respiratoryRate: data.vitalSigns?.respiratoryRate?.toString() ?? "",
        temperature: data.vitalSigns?.temperature?.toString() ?? "",
        weight: data.vitalSigns?.weight?.toString() ?? "",
        height: data.vitalSigns?.height?.toString() ?? "",
        oxygenSaturation: data.vitalSigns?.oxygenSaturation?.toString() ?? "",
      });
      const items = data.prescription?.items ?? [];
      setRxItems(
        items.length
          ? items.map((it) => ({
              drug: it.drug ?? "",
              dose: it.dose ?? "",
              frequency: it.frequency ?? "",
              duration: it.duration ?? "",
              instructions: it.instructions ?? "",
            }))
          : []
      );
      setRxNotes(data.prescription?.notes ?? "");
      // Tras hidratar, marcamos como limpio y habilitamos autosave.
      dirtyRef.current = { soap: false, vitals: false, rx: false };
      hydratedRef.current = true;
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al cargar la cita");
    } finally {
      setLoading(false);
    }
  }, [appointmentId, router]);

  useEffect(() => { fetchRecord(); }, [fetchRecord]);

  useEffect(() => {
    const token = getToken();
    // Si falla, se intenta de nuevo al imprimir.
    if (token) loadPrescriptionDoctor(token).then(setDoctor).catch(() => {});
  }, []);

  const bmi = useMemo(() => calcBmi(vitals.weight, vitals.height), [vitals.weight, vitals.height]);

  /**
   * Error de guardado, con la sección que lo produjo.
   *
   * Antes se usaba el `error` general y NUNCA se limpiaba al guardar bien: si
   * escribías una temperatura fuera de rango, el mensaje se quedaba pegado
   * aunque corrigieras el dato y el guardado siguiente funcionara. Como el
   * autosave reintenta solo, el dato SÍ quedaba guardado — pero la pantalla
   * seguía diciendo que había fallado.
   *
   * Se guarda la sección para no borrar el error de una al guardar bien en otra.
   */
  const [saveError, setSaveError] = useState<{ seccion: Seccion; msg: string } | null>(null);

  const marcarError = useCallback((seccion: Seccion, err: unknown, fallback: string) => {
    if (!mountedRef.current) return;
    setSaveError({ seccion, msg: err instanceof Error ? err.message : fallback });
  }, []);

  /** Se guardó bien: si el error visible era de esta sección, ya no aplica. */
  const limpiarError = useCallback((seccion: Seccion) => {
    setSaveError((prev) => (prev?.seccion === seccion ? null : prev));
  }, []);

  // ── Persistencia compartida (botón manual, autosave y salida) ──────────────
  // silent=true: guarda en segundo plano sin spinners ni mensajes.
  const persistSoap = useCallback(async (silent = false) => {
    const token = getToken();
    if (!token) return;
    if (!silent) { setSavingSoap(true); setSoapMsg(""); }
    try {
      await dashboard.upsertConsultationNote(appointmentId, soapRef.current, token);
      dirtyRef.current.soap = false;
      limpiarError("soap");
      if (!silent && mountedRef.current) {
        setSoapMsg("Nota guardada");
        setTimeout(() => { if (mountedRef.current) setSoapMsg(""); }, 2500);
      }
    } catch (err) {
      marcarError("soap", err, "Error al guardar nota");
    } finally {
      if (!silent && mountedRef.current) setSavingSoap(false);
    }
  }, [appointmentId, limpiarError, marcarError]);

  const persistVitals = useCallback(async (silent = false) => {
    const token = getToken();
    if (!token) return;
    if (!silent) { setSavingVitals(true); setVitalsMsg(""); }
    try {
      // Enviamos null explícito en los vacíos para que limpiar un vital lo borre en BD.
      const payload: Record<string, number | null> = {};
      for (const [k, v] of Object.entries(vitalsRef.current)) {
        payload[k] = v !== "" && !isNaN(Number(v)) ? Number(v) : null;
      }
      await dashboard.upsertVitalSigns(appointmentId, payload, token);
      dirtyRef.current.vitals = false;
      limpiarError("vitals");
      if (!silent && mountedRef.current) {
        setVitalsMsg("Signos vitales guardados");
        setTimeout(() => { if (mountedRef.current) setVitalsMsg(""); }, 2500);
      }
    } catch (err) {
      marcarError("vitals", err, "Error al guardar signos vitales");
    } finally {
      if (!silent && mountedRef.current) setSavingVitals(false);
    }
  }, [appointmentId, limpiarError, marcarError]);

  const persistRx = useCallback(async (silent = false) => {
    const token = getToken();
    if (!token) return;
    if (!silent) { setSavingRx(true); setRxMsg(""); }
    try {
      const items = rxItemsRef.current
        .filter((it) => it.drug.trim().length > 0)
        .map((it) => ({
          drug: it.drug.trim(),
          dose: it.dose.trim() || undefined,
          frequency: it.frequency.trim() || undefined,
          duration: it.duration.trim() || undefined,
          instructions: it.instructions.trim() || undefined,
        }));
      await dashboard.upsertPrescription(appointmentId, { items, notes: rxNotesRef.current }, token);
      dirtyRef.current.rx = false;
      limpiarError("rx");
      if (!silent && mountedRef.current) {
        setRxMsg("Receta guardada");
        setTimeout(() => { if (mountedRef.current) setRxMsg(""); }, 2500);
      }
    } catch (err) {
      marcarError("rx", err, "Error al guardar receta");
    } finally {
      if (!silent && mountedRef.current) setSavingRx(false);
    }
  }, [appointmentId, limpiarError, marcarError]);

  const handleSaveSoap = () => persistSoap(false);
  const handleSaveVitals = () => persistVitals(false);
  const handleSaveRx = () => persistRx(false);

  // Autosave con debounce: solo si ya hidratamos y la sección tiene cambios.
  useEffect(() => {
    if (!hydratedRef.current || !dirtyRef.current.soap) return;
    const t = setTimeout(() => persistSoap(true), 1500);
    return () => clearTimeout(t);
  }, [soap, persistSoap]);

  useEffect(() => {
    if (!hydratedRef.current || !dirtyRef.current.vitals) return;
    const t = setTimeout(() => persistVitals(true), 1500);
    return () => clearTimeout(t);
  }, [vitals, persistVitals]);

  useEffect(() => {
    if (!hydratedRef.current || !dirtyRef.current.rx) return;
    const t = setTimeout(() => persistRx(true), 1500);
    return () => clearTimeout(t);
  }, [rxItems, rxNotes, persistRx]);

  // Al desmontar (salir de la consulta) guardamos lo que quede pendiente.
  useEffect(() => {
    // Restaurar al montar: en StrictMode (dev) el efecto corre mount→unmount→mount,
    // y sin esto mountedRef quedaría en false y los spinners no se resetearían nunca.
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (dirtyRef.current.soap) persistSoap(true);
      if (dirtyRef.current.vitals) persistVitals(true);
      if (dirtyRef.current.rx) persistRx(true);
    };
  }, [persistSoap, persistVitals, persistRx]);

  // Cambiar de pestaña: vaciamos (flush) lo pendiente antes de cambiar de vista.
  const handleTabChange = async (next: Tab) => {
    if (dirtyRef.current.soap) await persistSoap(true);
    if (dirtyRef.current.vitals) await persistVitals(true);
    if (dirtyRef.current.rx) await persistRx(true);
    setTab(next);
  };

  /** Guarda lo pendiente y vuelve a solo lectura; si algo falla, sigue abierta. */
  const finishCorrection = async () => {
    setFinishing(true);
    await handleTabChange(tab);
    const { soap: s, vitals: v, rx } = dirtyRef.current;
    if (!s && !v && !rx) {
      setRxItems((items) => items.filter((it) => it.drug.trim()));
      setCorrecting(false);
    }
    setFinishing(false);
  };

  // Marcadores de cambios (disparan el autosave y el flush al salir).
  const updateSoap = (patch: Partial<typeof soap>) => {
    dirtyRef.current.soap = true;
    setSoap((s) => ({ ...s, ...patch }));
  };
  const updateVitals = (patch: Partial<typeof vitals>) => {
    dirtyRef.current.vitals = true;
    setVitals((v) => ({ ...v, ...patch }));
  };
  const setRxItemsDirty = (items: RxItem[]) => {
    dirtyRef.current.rx = true;
    setRxItems(items);
  };
  const setRxNotesDirty = (notes: string) => {
    dirtyRef.current.rx = true;
    setRxNotes(notes);
  };

  const handlePrintRx = async () => {
    const token = getToken();
    if (!token || !record) return;
    if (!doctor) {
      try {
        const loaded = await loadPrescriptionDoctor(token);
        flushSync(() => setDoctor(loaded));
      } catch (err) {
        marcarError("rx", err, "No se pudieron cargar tus datos para la receta");
        return;
      }
    }
    limpiarError("rx");
    // El título es el nombre que propone el navegador al guardar como PDF.
    const { patient, date } = record.appointment;
    const title = document.title;
    document.title = `Receta ${patient.name} ${date.slice(0, 10)}`;
    window.addEventListener("afterprint", () => { document.title = title; }, { once: true });
    window.print();
  };

  const rxToPrint = rxItems.filter((it) => it.drug.trim());

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-7 w-48 bg-gray-200 rounded animate-pulse" />
        <div className="h-32 bg-gray-200 rounded-xl animate-pulse" />
        <div className="h-96 bg-gray-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  if (error && !record) {
    return (
      <div className="text-center py-16">
        <AlertCircle className="w-12 h-12 text-red-400 mx-auto mb-3" strokeWidth={1.5} />
        <p className="text-sm text-gray-600 mb-4">{error}</p>
        <Link href={from ? getPatientListPath() : "/dashboard"} className="text-sm text-teal hover:underline">
          {from ? "Volver a pacientes" : "Volver a la agenda"}
        </Link>
      </div>
    );
  }

  if (!record) return null;

  // Se vuelve al sitio desde donde se abrió la consulta.
  const back =
    from === "pacientes"
      ? { href: getPatientListPath(), label: "Pacientes" }
      : from === "ficha"
        ? {
            href: `/dashboard/pacientes/${record.appointment.patient.id}?tab=historial`,
            label: "Ficha del paciente",
          }
        : { href: "/dashboard", label: "Agenda" };

  const isOldVisit =
    record.appointment.status === "COMPLETED" && isPastDay(record.appointment.date);
  const readOnly = isOldVisit && !correcting;

  const age = ageFromBirthDate(record.appointment.patient.dateOfBirth);

  return (
    <div className="no-print-wrapper">
      <Link
        href={back.href}
        className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-teal mb-4 no-print"
      >
        <ChevronLeft className="w-4 h-4" />
        {back.label}
      </Link>

      {/* Patient + appointment header */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-5 mb-4 no-print">
        <div className="flex items-start gap-4">
          <div className="w-14 h-14 rounded-xl bg-teal/10 flex items-center justify-center shrink-0">
            <User className="w-7 h-7 text-teal" strokeWidth={1.5} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <Link
                href={`/dashboard/pacientes/${record.appointment.patient.id}`}
                className="text-lg font-bold text-navy hover:text-teal"
              >
                {record.appointment.patient.name}
              </Link>
              {record.antecedentes?.isVip && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-800">
                  VIP
                </span>
              )}
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs ${
                  record.appointment.reason === "FOLLOW_UP"
                    ? "bg-violet-50 text-violet-700"
                    : "bg-blue-50 text-blue-700"
                }`}
              >
                {record.appointment.reason === "RESULTS_DELIVERY" ? (
                  <FileText className="w-3 h-3" strokeWidth={1.5} />
                ) : (
                  <Stethoscope className="w-3 h-3" strokeWidth={1.5} />
                )}
                {record.appointment.reason === "RESULTS_DELIVERY"
                  ? "Entrega resultados"
                  : record.appointment.reason === "FOLLOW_UP"
                    ? "Seguimiento"
                    : "Consulta"}
              </span>
              {record.appointment.queuePosition != null && (
                <span className="text-xs text-gray-500">Turno #{record.appointment.queuePosition}</span>
              )}
              <button
                onClick={() => setShowFollowUp(true)}
                className="ml-auto inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border border-teal text-teal hover:bg-teal/5"
              >
                <CalendarPlus className="w-3.5 h-3.5" strokeWidth={1.5} />
                Agendar seguimiento
              </button>
            </div>
            {followUpMsg && (
              <p className="mt-1.5 text-xs text-green-700">{followUpMsg}</p>
            )}
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-600">
              <span className="inline-flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 text-gray-400" strokeWidth={1.5} />
                {record.appointment.patient.phone}
              </span>
              {record.appointment.patient.cedula && (
                <span className="inline-flex items-center gap-1.5">
                  <IdCard className="w-3.5 h-3.5 text-gray-400" strokeWidth={1.5} />
                  {record.appointment.patient.cedula}
                </span>
              )}
              {age !== null && (
                <span className="inline-flex items-center gap-1.5">
                  <Cake className="w-3.5 h-3.5 text-gray-400" strokeWidth={1.5} />
                  {age} años
                </span>
              )}
              {record.antecedentes?.bloodType && (
                <span className="inline-flex items-center gap-1.5 text-red-600 font-medium">
                  <Heart className="w-3.5 h-3.5" strokeWidth={1.5} />
                  {record.antecedentes.bloodType}
                </span>
              )}
            </div>
            {/* Alerts: alergias y crónicos visibles siempre */}
            {(record.antecedentes?.allergies || record.antecedentes?.chronicConditions) && (
              <div className="mt-3 grid gap-2">
                {record.antecedentes?.allergies && (
                  <div className="inline-flex items-start gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
                    <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" strokeWidth={1.5} />
                    <span><strong>Alergias:</strong> {record.antecedentes.allergies}</span>
                  </div>
                )}
                {record.antecedentes?.chronicConditions && (
                  <div className="inline-flex items-start gap-2 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
                    <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" strokeWidth={1.5} />
                    <span><strong>Crónicas:</strong> {record.antecedentes.chronicConditions}</span>
                  </div>
                )}
              </div>
            )}
            {record.antecedentes?.currentMedications && (
              <p className="mt-2 text-xs text-gray-600">
                <strong className="text-gray-700">Medicación habitual:</strong> {record.antecedentes.currentMedications}
              </p>
            )}
          </div>
        </div>
      </div>

      {isOldVisit && (
        <div
          className={`mb-4 flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3 text-sm no-print ${
            correcting
              ? "border-amber-300 bg-amber-50 text-amber-900"
              : "border-gray-200 bg-gray-50 text-gray-700"
          }`}
        >
          {correcting ? (
            <Pencil className="w-4 h-4 shrink-0" strokeWidth={1.5} />
          ) : (
            <Lock className="w-4 h-4 shrink-0 text-gray-500" strokeWidth={1.5} />
          )}
          <p className="flex-1 min-w-[14rem]">
            {correcting ? "Estás corrigiendo la consulta del " : "Consulta completada el "}
            <strong>{formatCalendarDate(record.appointment.date)}</strong>.{" "}
            {correcting ? "Los cambios se guardan solos." : "Está en solo lectura."}
          </p>
          <button
            onClick={correcting ? finishCorrection : () => setCorrecting(true)}
            disabled={finishing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-navy bg-white px-3 py-1.5 text-sm font-medium text-navy hover:bg-navy/5 disabled:opacity-60"
          >
            {finishing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : correcting ? (
              <Check className="w-4 h-4" strokeWidth={1.5} />
            ) : (
              <Pencil className="w-4 h-4" strokeWidth={1.5} />
            )}
            {correcting ? "Terminar" : "Corregir"}
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 border-b border-gray-200 mb-4 no-print">
        {(["nota", "vitales", "receta"] as const).map((t) => {
          const labels: Record<Tab, string> = { nota: "Nota SOAP", vitales: "Signos vitales", receta: "Receta" };
          const icons: Record<Tab, React.ElementType> = { nota: ClipboardList, vitales: Activity, receta: Pill };
          const Icon = icons[t];
          const active = tab === t;
          return (
            <button
              key={t}
              onClick={() => handleTabChange(t)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
                active ? "border-teal text-teal" : "border-transparent text-gray-500 hover:text-gray-700"
              }`}
            >
              <Icon className="w-4 h-4" strokeWidth={1.5} />
              {labels[t]}
            </button>
          );
        })}
      </div>

      {error && (
        <div className="mb-4 p-3 rounded-lg border border-red-300 bg-red-50 text-red-700 text-sm no-print">
          {error}
        </div>
      )}

      {/* Error de guardado. Desaparece solo en cuanto esa seccion guarda bien,
          y ofrece ir a la pestaña del dato que fallo. */}
      {saveError && (
        <div className="mb-4 p-3 rounded-lg border border-red-300 bg-red-50 text-red-700 text-sm no-print flex items-start gap-3">
          <span className="flex-1">{saveError.msg}</span>
          {tab !== TAB_DE_SECCION[saveError.seccion] && (
            <button
              onClick={() => setTab(TAB_DE_SECCION[saveError.seccion])}
              className="shrink-0 underline font-medium hover:text-red-900"
            >
              Ver
            </button>
          )}
          <button
            onClick={() => setSaveError(null)}
            className="shrink-0 text-red-400 hover:text-red-700"
            aria-label="Cerrar aviso"
          >
            ✕
          </button>
        </div>
      )}

      {/* SOAP */}
      {tab === "nota" && (
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6 no-print">
          <div className="space-y-4">
            <SoapField
              readOnly={readOnly}
              letter="S" title="Subjetivo" hint="Motivo de consulta, síntomas, anamnesis"
              value={soap.subjective}
              onChange={(v) => updateSoap({ subjective: v })}
            />
            <SoapField
              readOnly={readOnly}
              letter="O" title="Objetivo" hint="Examen físico, hallazgos clínicos"
              value={soap.objective}
              onChange={(v) => updateSoap({ objective: v })}
            />
            <SoapField
              readOnly={readOnly}
              letter="A" title="Análisis / Diagnóstico" hint="Impresión clínica, diagnóstico"
              value={soap.assessment}
              onChange={(v) => updateSoap({ assessment: v })}
            />
            <SoapField
              readOnly={readOnly}
              letter="P" title="Plan / Indicaciones" hint="Próximos pasos, estudios, recomendaciones"
              value={soap.plan}
              onChange={(v) => updateSoap({ plan: v })}
            />
          </div>
          {!readOnly && <SaveBar saving={savingSoap} msg={soapMsg} onSave={handleSaveSoap} />}
        </div>
      )}

      {/* Vitales */}
      {tab === "vitales" && (
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6 no-print">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <VitalsField readOnly={readOnly} label="PA sistólica" unit="mmHg" value={vitals.bloodPressureSys}
              onChange={(v) => updateVitals({ bloodPressureSys: v })} />
            <VitalsField readOnly={readOnly} label="PA diastólica" unit="mmHg" value={vitals.bloodPressureDia}
              onChange={(v) => updateVitals({ bloodPressureDia: v })} />
            <VitalsField readOnly={readOnly} label="Frecuencia cardíaca" unit="lpm" value={vitals.heartRate}
              onChange={(v) => updateVitals({ heartRate: v })} />
            <VitalsField readOnly={readOnly} label="Frecuencia respiratoria" unit="rpm" value={vitals.respiratoryRate}
              onChange={(v) => updateVitals({ respiratoryRate: v })} />
            <VitalsField readOnly={readOnly} label="Temperatura" unit="°C" step="0.1" value={vitals.temperature}
              onChange={(v) => updateVitals({ temperature: v })} />
            <VitalsField readOnly={readOnly} label="Saturación O₂" unit="%" value={vitals.oxygenSaturation}
              onChange={(v) => updateVitals({ oxygenSaturation: v })} />
            <VitalsField readOnly={readOnly} label="Peso" unit="kg" step="0.1" value={vitals.weight}
              onChange={(v) => updateVitals({ weight: v })} />
            <VitalsField readOnly={readOnly} label="Talla" unit="cm" value={vitals.height}
              onChange={(v) => updateVitals({ height: v })} />
          </div>
          {bmi && (
            <div className="mt-5 inline-flex items-center gap-3 px-4 py-2.5 bg-gray-50 rounded-lg border border-gray-200">
              <span className="text-xs uppercase tracking-wide text-gray-500">IMC</span>
              <span className="text-xl font-bold text-gray-900">{bmi.bmi}</span>
              <span className={`text-sm font-medium ${bmi.color}`}>{bmi.label}</span>
            </div>
          )}
          {!readOnly && <SaveBar saving={savingVitals} msg={vitalsMsg} onSave={handleSaveVitals} />}
        </div>
      )}

      {/* Receta */}
      {tab === "receta" && (
        <>
          <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6 no-print">
            <div className="flex items-center justify-between mb-4">
              <p className="text-sm font-medium text-gray-700">Medicamentos</p>
              {!readOnly && (
                <button
                  onClick={() => setRxItemsDirty([...rxItems, emptyRxItem()])}
                  className="inline-flex items-center gap-1.5 text-sm text-teal hover:text-teal-dark"
                >
                  <Plus className="w-4 h-4" strokeWidth={1.5} />
                  Agregar
                </button>
              )}
            </div>
            {rxItems.length === 0 ? (
              <div className="text-center py-8 border-2 border-dashed border-gray-200 rounded-lg">
                <Pill className="w-10 h-10 text-gray-300 mx-auto mb-2" strokeWidth={1.5} />
                <p className="text-sm text-gray-500">
                  {readOnly
                    ? "Sin medicamentos en esta consulta."
                    : "Sin medicamentos. Agrega uno o usa solo las indicaciones de abajo."}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {rxItems.map((it, idx) => (
                  <div key={idx} className="border border-gray-200 rounded-lg p-4 grid grid-cols-1 md:grid-cols-12 gap-3">
                    <div className="md:col-span-5">
                      <label className="block text-xs font-medium text-gray-500 mb-1">Medicamento</label>
                      <input
                        type="text"
                        readOnly={readOnly}
                        value={it.drug}
                        onChange={(e) => updateRxItem(idx, "drug", e.target.value, rxItems, setRxItemsDirty)}
                        placeholder={readOnly ? "" : "Amoxicilina 500mg"}
                        className="form-input"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-xs font-medium text-gray-500 mb-1">Dosis</label>
                      <input
                        type="text"
                        readOnly={readOnly}
                        value={it.dose}
                        onChange={(e) => updateRxItem(idx, "dose", e.target.value, rxItems, setRxItemsDirty)}
                        placeholder={readOnly ? "" : "1 cápsula"}
                        className="form-input"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-xs font-medium text-gray-500 mb-1">Frecuencia</label>
                      <input
                        type="text"
                        readOnly={readOnly}
                        value={it.frequency}
                        onChange={(e) => updateRxItem(idx, "frequency", e.target.value, rxItems, setRxItemsDirty)}
                        placeholder={readOnly ? "" : "c/ 8h"}
                        className="form-input"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-xs font-medium text-gray-500 mb-1">Duración</label>
                      <input
                        type="text"
                        readOnly={readOnly}
                        value={it.duration}
                        onChange={(e) => updateRxItem(idx, "duration", e.target.value, rxItems, setRxItemsDirty)}
                        placeholder={readOnly ? "" : "7 días"}
                        className="form-input"
                      />
                    </div>
                    <div className="md:col-span-1 flex md:items-end md:justify-end">
                      {!readOnly && (
                        <button
                          onClick={() => setRxItemsDirty(rxItems.filter((_, i) => i !== idx))}
                          className="inline-flex items-center justify-center w-10 h-10 rounded-lg text-red-500 hover:bg-red-50"
                          title="Eliminar"
                        >
                          <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                        </button>
                      )}
                    </div>
                    <div className="md:col-span-12">
                      <label className="block text-xs font-medium text-gray-500 mb-1">Instrucciones</label>
                      <input
                        type="text"
                        readOnly={readOnly}
                        value={it.instructions}
                        onChange={(e) => updateRxItem(idx, "instructions", e.target.value, rxItems, setRxItemsDirty)}
                        placeholder={readOnly ? "" : "Tomar con alimentos"}
                        className="form-input"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-5">
              <label className="block text-sm font-medium text-gray-700 mb-1.5">Indicaciones adicionales</label>
              <textarea
                value={rxNotes}
                readOnly={readOnly}
                onChange={(e) => setRxNotesDirty(e.target.value)}
                rows={3}
                placeholder={readOnly ? "Sin datos" : "Reposo, dieta blanda, control en 7 días, etc."}
                className="form-input"
              />
            </div>

            {doctor && !doctor.licenseNumber?.trim() && (
              <p className="mt-4 text-xs text-amber-700">
                Tu perfil no tiene exequátur, así que la receta sale con el espacio en blanco.{" "}
                <Link href="/dashboard/perfil" className="font-semibold underline">
                  Agregarlo
                </Link>
              </p>
            )}

            <div className="flex items-center justify-end gap-3 mt-6 pt-4 border-t border-gray-100">
              {rxMsg && <span className="text-sm text-teal">{rxMsg}</span>}
              <button
                onClick={handlePrintRx}
                disabled={rxToPrint.length === 0 && !rxNotes.trim()}
                className="disabled:opacity-50 inline-flex items-center gap-2 border border-navy text-navy px-4 py-2 rounded-lg text-sm font-medium hover:bg-navy/5"
              >
                <Printer className="w-4 h-4" strokeWidth={1.5} />
                Imprimir
              </button>
              {!readOnly && (
                <button
                  onClick={handleSaveRx}
                  disabled={savingRx}
                  className="inline-flex items-center gap-2 bg-navy text-white px-5 py-2 rounded-lg text-sm font-medium hover:bg-navy-dark disabled:opacity-60"
                >
                  {savingRx ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  Guardar
                </button>
              )}
            </div>
          </div>

          {/* Printable receta (hidden until print) */}
          <div className="print-only">
            {doctor && (
              <PrescriptionPrint
                doctor={doctor}
                patient={record.appointment.patient}
                date={record.appointment.date}
                items={rxToPrint}
                notes={rxNotes}
              />
            )}
          </div>
        </>
      )}

      <style jsx>{`
        :global(.form-input) {
          width: 100%;
          border: 1px solid #d1d5db;
          border-radius: 0.5rem;
          padding: 0.625rem 0.875rem;
          font-size: 0.875rem;
          outline: none;
          transition: border-color 0.15s, box-shadow 0.15s;
        }
        :global(.form-input:focus) {
          border-color: #14b8a6;
          box-shadow: 0 0 0 2px rgba(20, 184, 166, 0.2);
        }
        :global(.form-input:read-only) {
          background: #f9fafb;
          border-color: #e5e7eb;
          box-shadow: none;
          field-sizing: content; /* el texto largo se lee completo */
        }
        :global(.print-only) { display: none; }
        @media print {
          :global(.no-print) { display: none !important; }
          :global(.no-print-wrapper > *:not(.print-only)) { display: none !important; }
          :global(.print-only) { display: block !important; }
        }
      `}</style>

      {showFollowUp && (
        <FollowUpModal
          patientId={record.appointment.patient.id}
          patientName={record.appointment.patient.name}
          parentAppointmentId={record.appointment.id}
          onClose={() => setShowFollowUp(false)}
          onCreated={(fecha) => {
            setShowFollowUp(false);
            setFollowUpMsg(
              `Seguimiento agendado para el ${fecha}. La secretaria le asignará su turno.`,
            );
          }}
        />
      )}
    </div>
  );
}

function updateRxItem(
  idx: number,
  key: keyof RxItem,
  value: string,
  items: RxItem[],
  setItems: (items: RxItem[]) => void,
) {
  setItems(items.map((it, i) => (i === idx ? { ...it, [key]: value } : it)));
}

function SoapField({
  letter, title, hint, value, onChange, readOnly,
}: { readOnly: boolean; letter: string; title: string; hint: string; value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <div className="flex items-baseline gap-2 mb-1">
        <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-teal/10 text-teal text-sm font-bold">
          {letter}
        </span>
        <label className="text-sm font-medium text-gray-700">{title}</label>
      </div>
      <p className="text-xs text-gray-500 mb-1.5 ml-8">{hint}</p>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={3}
        readOnly={readOnly}
        placeholder={readOnly ? "Sin datos" : undefined}
        className="form-input"
      />
    </div>
  );
}

function VitalsField({
  label, unit, value, onChange, step, readOnly,
}: { readOnly: boolean; label: string; unit: string; value: string; onChange: (v: string) => void; step?: string }) {
  return (
    <div>
      <label className="block text-xs font-medium text-gray-600 mb-1">{label}</label>
      <div className="relative">
        <input
          type="number"
          inputMode="decimal"
          step={step ?? "1"}
          readOnly={readOnly}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="form-input pr-12"
        />
        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">{unit}</span>
      </div>
    </div>
  );
}

function SaveBar({ saving, msg, onSave }: { saving: boolean; msg: string; onSave: () => void }) {
  return (
    <div className="flex items-center justify-end gap-3 mt-6 pt-4 border-t border-gray-100">
      {msg && <span className="text-sm text-teal">{msg}</span>}
      <button
        onClick={onSave}
        disabled={saving}
        className="inline-flex items-center gap-2 bg-navy text-white px-5 py-2 rounded-lg text-sm font-medium hover:bg-navy-dark disabled:opacity-60"
      >
        {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
        Guardar
      </button>
    </div>
  );
}
