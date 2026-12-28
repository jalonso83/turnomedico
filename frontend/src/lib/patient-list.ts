/** Cómo se ve la lista de pacientes. Página y búsqueda van en la dirección. */

export const PAGE_SIZES = [10, 20, 50, 100] as const;
export type PatientSort = "recent" | "name";

const LIST_PATH = "/dashboard/pacientes";
const QUERY_KEY = "turnomedico_pacientes_vista";
const SIZE_KEY = "turnomedico_pacientes_por_pagina";
const SORT_KEY = "turnomedico_pacientes_orden";

export function getPageSize(): number {
  const saved = Number(localStorage.getItem(SIZE_KEY));
  return PAGE_SIZES.find((size) => size === saved) ?? PAGE_SIZES[0];
}

export function savePageSize(size: number): void {
  localStorage.setItem(SIZE_KEY, String(size));
}

export function getPatientSort(): PatientSort {
  return localStorage.getItem(SORT_KEY) === "name" ? "name" : "recent";
}

export function savePatientSort(sort: PatientSort): void {
  localStorage.setItem(SORT_KEY, sort);
}

/** La ficha vuelve a la misma página y búsqueda de donde salió. */
export function savePatientListQuery(query: string): void {
  sessionStorage.setItem(QUERY_KEY, query);
}

export function getPatientListPath(): string {
  const query = sessionStorage.getItem(QUERY_KEY);
  return query ? `${LIST_PATH}?${query}` : LIST_PATH;
}

/** Al cambiar de consultorio o cerrar sesión: esa página ya no aplica. */
export function clearPatientListQuery(): void {
  sessionStorage.removeItem(QUERY_KEY);
}
