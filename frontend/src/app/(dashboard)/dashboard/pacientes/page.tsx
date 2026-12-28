"use client";

import { Fragment, Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  Users,
  Search,
  Phone,
  Calendar,
  ChevronDown,
  ChevronUp,
  Clock,
  ArrowRight,
  Pencil,
} from "lucide-react";
import { getToken, dashboard } from "@/lib/api";
import { historyStatusLabel } from "@/lib/appointment-status";
import { formatCalendarDate } from "@/lib/dates";
import {
  getPageSize,
  getPatientSort,
  PAGE_SIZES,
  PatientSort,
  savePageSize,
  savePatientListQuery,
  savePatientSort,
} from "@/lib/patient-list";
import Pagination from "@/components/Pagination";

interface HistoryEntry {
  id: string;
  date: string;
  startTime: string | null;
  status: string;
}

type PatientPage = Awaited<ReturnType<typeof dashboard.getPatients>>;

export default function PacientesPage() {
  return (
    <Suspense>
      <PatientList />
    </Suspense>
  );
}

function PatientList() {
  const router = useRouter();
  // La página y la búsqueda viven en la dirección: así se conservan al
  // recargar y al volver de una ficha.
  const params = useSearchParams();
  const query = params.get("q") ?? "";
  const requestedPage = Math.max(Math.trunc(Number(params.get("pagina"))) || 1, 1);
  const [limit, setLimit] = useState(getPageSize);
  const [sort, setSort] = useState(getPatientSort);

  const [search, setSearch] = useState(query);
  const [syncedQuery, setSyncedQuery] = useState(query);
  if (query !== syncedQuery) {
    setSyncedQuery(query);
    setSearch(query);
  }
  const searchTimeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const topRef = useRef<HTMLDivElement>(null);

  const requestKey = JSON.stringify([query, requestedPage, limit, sort]);
  const [loadedKey, setLoadedKey] = useState("");
  const loading = loadedKey !== requestKey;
  const [result, setResult] = useState<PatientPage | null>(null);
  const [error, setError] = useState("");
  // El paciente abierto también va en la dirección: al volver de una consulta
  // la lista aparece como se dejó.
  const expandedId = params.get("paciente");
  const [history, setHistory] = useState<Record<string, HistoryEntry[]>>({});

  const patients = result?.patients ?? [];
  const total = result?.total ?? 0;
  const page = result?.page ?? 1;
  const totalPages = result?.totalPages ?? 1;
  const pageSize = result?.limit ?? limit;

  useEffect(() => {
    const token = getToken();
    if (!token) {
      router.push("/login");
      return;
    }
    // Si llega tarde la respuesta de una búsqueda anterior, se ignora.
    let current = true;
    dashboard
      .getPatients(token, { search: query.trim(), page: requestedPage, limit, sort })
      .then((data) => {
        if (!current) return;
        setResult(data);
        setError("");
      })
      .catch((err) => {
        if (current) setError(err instanceof Error ? err.message : "Error al cargar pacientes");
      })
      .finally(() => {
        if (current) setLoadedKey(requestKey);
      });
    return () => {
      current = false;
    };
  }, [router, query, requestedPage, limit, sort, requestKey]);

  useEffect(() => savePatientListQuery(params.toString()), [params]);
  useEffect(() => () => clearTimeout(searchTimeout.current), []);

  const showList = (q: string, pageNumber: number) => {
    const next = new URLSearchParams();
    if (q) next.set("q", q);
    if (pageNumber > 1) next.set("pagina", String(pageNumber));
    const qs = next.toString();
    window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname);
  };

  const goToPage = (p: number) => {
    showList(query, p);
    topRef.current?.scrollIntoView({ block: "nearest" });
  };

  // Una búsqueda, tamaño u orden nuevo siempre arranca en la página 1.
  const handleSearchChange = (value: string) => {
    setSearch(value);
    clearTimeout(searchTimeout.current);
    searchTimeout.current = setTimeout(() => showList(value, 1), 400);
  };

  const handleLimitChange = (value: number) => {
    setLimit(value);
    savePageSize(value);
    showList(query, 1);
  };

  const handleSortChange = (value: PatientSort) => {
    setSort(value);
    savePatientSort(value);
    showList(query, 1);
  };

  const toggleExpand = (patientId: string) => {
    const next = new URLSearchParams(params.toString());
    if (expandedId === patientId) next.delete("paciente");
    else next.set("paciente", patientId);
    const qs = next.toString();
    window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname);
  };

  useEffect(() => {
    const token = getToken();
    if (!token || !expandedId || history[expandedId]) return;
    let current = true;
    dashboard
      .getPatientHistory(expandedId, token)
      .then((data) => {
        const entries = Array.isArray(data)
          ? data
          : ((data as { appointments?: HistoryEntry[] })?.appointments ?? []);
        return entries as HistoryEntry[];
      })
      .catch(() => [] as HistoryEntry[])
      .then((entries) => {
        if (current) setHistory((prev) => ({ ...prev, [expandedId]: entries }));
      });
    return () => {
      current = false;
    };
  }, [expandedId, history]);

  if (loading && !result) {
    return (
      <div>
        <div className="mb-6">
          <div className="h-7 w-36 bg-gray-200 rounded animate-pulse mb-2" />
          <div className="h-4 w-72 bg-gray-200 rounded animate-pulse" />
        </div>
        <div className="h-12 w-full bg-gray-200 rounded-lg animate-pulse mb-6" />
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6 space-y-4">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="flex items-center gap-6">
              <div className="h-4 w-40 bg-gray-200 rounded animate-pulse" />
              <div className="h-4 w-28 bg-gray-200 rounded animate-pulse" />
              <div className="h-4 w-24 bg-gray-200 rounded animate-pulse" />
              <div className="h-6 w-20 bg-gray-200 rounded-full animate-pulse" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* Header */}
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-navy">Pacientes</h1>
        <p className="text-sm text-gray-500 mt-0.5">
          Historial de pacientes que han agendado o visitado tu consultorio
        </p>
      </div>

      {/* Error */}
      {error && (
        <div className="mb-4 p-3 rounded-lg border border-red-300 bg-red-50 text-red-700 text-sm">
          {error}
        </div>
      )}

      {/* Search */}
      <div ref={topRef} className="flex flex-wrap items-center gap-3 mb-6">
        <div className="relative flex-1 min-w-64">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" strokeWidth={1.5} />
          <input
            type="text"
            placeholder="Buscar por nombre o teléfono..."
            value={search}
            onChange={(e) => handleSearchChange(e.target.value)}
            className="w-full pl-10 pr-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-teal focus:border-teal outline-none transition-colors"
          />
        </div>
        <label className="flex items-center gap-2 text-sm text-gray-600">
          Ordenar por
          <select
            value={sort}
            onChange={(e) => handleSortChange(e.target.value as PatientSort)}
            className="border border-gray-300 bg-white rounded-lg px-3 py-3 text-sm text-navy focus:ring-2 focus:ring-teal outline-none"
          >
            <option value="recent">Recientes</option>
            <option value="name">Nombre (A-Z)</option>
          </select>
        </label>
      </div>

      {/* Table or Empty State */}
      {patients.length > 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          <table className="w-full">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200">
                <th className="text-left text-xs font-semibold text-navy uppercase tracking-wider px-6 py-3">
                  Nombre
                </th>
                {/* Anchos fijos en las columnas de dato: sin esto, el ancho lo
                    decide el contenido y las columnas se mueven de una carga a
                    otra segun el largo de los telefonos o las fechas. */}
                <th className="w-44 text-left text-xs font-semibold text-navy uppercase tracking-wider px-6 py-3">
                  Teléfono
                </th>
                <th className="w-44 text-left text-xs font-semibold text-navy uppercase tracking-wider px-6 py-3">
                  Última visita
                </th>
                <th className="w-36 text-left text-xs font-semibold text-navy uppercase tracking-wider px-6 py-3">
                  Total visitas
                </th>
                <th className="w-28 text-left text-xs font-semibold text-navy uppercase tracking-wider px-6 py-3">
                  Ficha
                </th>
                <th className="w-24 text-right text-xs font-semibold text-navy uppercase tracking-wider px-6 py-3">
                  Historial
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {patients.map((patient) => {
                const isExpanded = expandedId === patient.id;
                const patientHistory = history[patient.id];
                const isLoadingHistory = isExpanded && !patientHistory;

                return (
                  <Fragment key={patient.id}>
                    {/* Fila resumen: celdas de tabla reales, para que caigan
                        debajo de su encabezado. Antes era un solo td con
                        colSpan={5} y un flexbox adentro con anchos propios:
                        dos sistemas de layout distintos que no podian
                        alinearse, y por eso Telefono y Ultima visita salian
                        corridas respecto a su etiqueta. */}
                    <tr
                      className="hover:bg-gray-50 transition-colors cursor-pointer"
                      onClick={() => toggleExpand(patient.id)}
                    >
                      <td className="px-6 py-4">
                        <p className="text-sm font-medium text-gray-900">{patient.name}</p>
                        {patient.possibleDuplicate && (
                          <p className="text-xs text-amber-700 mt-0.5">
                            Posible duplicado de {patient.possibleDuplicate}
                          </p>
                        )}
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-1.5 text-sm text-gray-600">
                          <Phone className="w-3.5 h-3.5 text-gray-400 shrink-0" strokeWidth={1.5} />
                          {patient.phone}
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-1.5 text-sm text-gray-600">
                          <Calendar className="w-3.5 h-3.5 text-gray-400 shrink-0" strokeWidth={1.5} />
                          {patient.lastVisit ? formatCalendarDate(patient.lastVisit) : "N/A"}
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-teal/10 text-teal whitespace-nowrap">
                          {patient.totalAppointments} {patient.totalAppointments === 1 ? "visita" : "visitas"}
                        </span>
                      </td>
                      <td className="px-6 py-4">
                        <Link
                          href={`/dashboard/pacientes/${patient.id}`}
                          onClick={(e) => e.stopPropagation()}
                          aria-label={`Editar a ${patient.name}`}
                          className="inline-flex items-center gap-1.5 text-sm font-medium text-teal hover:text-teal-dark"
                        >
                          <Pencil className="w-3.5 h-3.5" strokeWidth={1.5} />
                          Editar
                        </Link>
                      </td>
                      <td className="px-6 py-4 text-right">
                        {isExpanded ? (
                          <ChevronUp className="w-5 h-5 text-gray-400 inline" />
                        ) : (
                          <ChevronDown className="w-5 h-5 text-gray-400 inline" />
                        )}
                      </td>
                    </tr>

                    {/* Historial: fila aparte que ocupa todo el ancho */}
                    {isExpanded && (
                      <tr>
                        <td colSpan={6} className="px-6 pb-4 bg-gray-50/50">
                          {isLoadingHistory ? (
                            <div className="py-4 space-y-2">
                              {[1, 2].map((i) => (
                                <div key={i} className="h-8 w-full bg-gray-200 rounded animate-pulse" />
                              ))}
                            </div>
                          ) : patientHistory && patientHistory.length > 0 ? (
                            <div className="space-y-2 py-2">
                              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">
                                Historial de citas
                              </p>
                              {patientHistory.map((entry) => (
                                <Link
                                  key={entry.id}
                                  href={`/dashboard/agenda/${entry.id}?desde=pacientes`}
                                  className="group flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 bg-white rounded-lg border border-gray-100 hover:border-teal hover:shadow-sm transition-all"
                                >
                                  <Calendar className="w-4 h-4 text-gray-400" strokeWidth={1.5} />
                                  <span className="text-sm text-gray-700">
                                    {formatCalendarDate(entry.date)}
                                  </span>
                                  {entry.startTime && (
                                    <span className="inline-flex items-center gap-1.5 text-sm text-gray-600">
                                      <Clock className="w-3.5 h-3.5 text-gray-400" strokeWidth={1.5} />
                                      {entry.startTime}
                                    </span>
                                  )}
                                  <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">
                                    {historyStatusLabel(entry.status, entry.date)}
                                  </span>
                                  <span
                                    className={`ml-auto inline-flex items-center gap-1.5 text-sm font-medium group-hover:text-teal-dark ${
                                      entry.status === "COMPLETED" ? "text-teal" : "text-gray-500"
                                    }`}
                                  >
                                    {entry.status === "COMPLETED" ? "Ver consulta" : "Ver cita"}
                                    <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
                                  </span>
                                </Link>
                              ))}
                            </div>
                          ) : (
                            <p className="text-sm text-gray-500 py-3">Sin historial de citas disponible.</p>
                          )}
                          <div className="pt-2 mt-2 border-t border-gray-100">
                            <Link
                              href={`/dashboard/pacientes/${patient.id}`}
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-1.5 text-sm font-medium text-teal hover:text-teal-dark"
                            >
                              Ver ficha completa
                              <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
                            </Link>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>

          {/* Siempre visible, aunque haya una sola página: así se sabe que la
              lista tiene límite. */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 bg-gray-50 px-6 py-3">
            <p className="text-xs text-gray-600">
              Mostrando{" "}
              <span className="font-semibold text-navy">
                {(page - 1) * pageSize + 1} a {(page - 1) * pageSize + patients.length}
              </span>{" "}
              de <span className="font-semibold text-navy">{total}</span>
              {total === 1 ? " paciente" : " pacientes"}
            </p>
            <label className="flex items-center gap-2 text-xs text-gray-600">
              Ver
              <select
                value={limit}
                onChange={(e) => handleLimitChange(Number(e.target.value))}
                className="border border-gray-300 bg-white rounded-lg px-2 py-1.5 text-xs text-navy focus:ring-2 focus:ring-teal outline-none"
              >
                {PAGE_SIZES.map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>
              por página
            </label>
            <Pagination page={page} totalPages={totalPages} disabled={loading} onChange={goToPage} />
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-12 text-center">
          <div className="w-20 h-20 bg-teal/10 rounded-2xl flex items-center justify-center mx-auto mb-5">
            <Users className="w-10 h-10 text-teal" strokeWidth={1.5} />
          </div>
          <h3 className="text-lg font-semibold text-gray-900 mb-2">
            {query
              ? "No se encontraron pacientes"
              : "Aún no tienes pacientes registrados"}
          </h3>
          <p className="text-sm text-gray-500 max-w-md mx-auto">
            {query
              ? "Intenta con otro nombre o número de teléfono."
              : "Cuando tus pacientes agenden citas o los registres como pacientes sin cita, aparecerán aquí con su historial de visitas."}
          </p>
        </div>
      )}
    </div>
  );
}
