import { Prisma } from '@prisma/client';

/**
 * El teléfono NO identifica al paciente: varias personas de una familia pueden
 * compartirlo. Dentro de un consultorio, la misma persona es la que tiene el
 * mismo teléfono Y el mismo nombre.
 *
 * Ante la duda se crea otra ficha: un duplicado se corrige, pero dos personas
 * en una misma ficha mezclan sus expedientes.
 */

export interface PatientRef {
  id: string;
  name: string;
}

/** Los 10 dígitos del número, sin guiones ni el 1 inicial. */
export function phoneDigits(phone: string): string {
  return phone.replace(/\D/g, '').slice(-10);
}

/** "  María  PÉREZ " y "maria perez" son el mismo nombre. */
function nameWords(name: string): string[] {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

export function isSameName(a: string, b: string): boolean {
  return nameWords(a).join(' ') === nameWords(b).join(' ');
}

/** Un nombre contiene al otro: "Ana Pérez" y "Ana Pérez Gómez". */
export function isPossibleDuplicate(a: string, b: string): boolean {
  const [short, long] = [nameWords(a), nameWords(b)].sort(
    (x, y) => x.length - y.length,
  );
  return short.length > 0 && short.every((word) => long.includes(word));
}

/** Pacientes de ESTE consultorio con alguno de esos teléfonos. */
export async function findPatientsByPhones(
  db: Prisma.TransactionClient,
  tenantId: string,
  phones: string[],
): Promise<(PatientRef & { digits: string })[]> {
  const digits = [...new Set(phones.map(phoneDigits))].filter(Boolean);
  if (digits.length === 0) return [];
  return db.$queryRaw<(PatientRef & { digits: string })[]>`
    SELECT * FROM (
      SELECT p.id, p.name, p.created_at,
             right(regexp_replace(p.phone, '[^0-9]', '', 'g'), 10) AS digits
      FROM patients p
      JOIN tenant_patients tp ON tp.patient_id = p.id
      WHERE tp.tenant_id = ${tenantId}
    ) AS found
    WHERE digits IN (${Prisma.join(digits)})
    ORDER BY created_at`;
}

/**
 * La ficha de esa persona en el consultorio, o una nueva.
 * Hay que llamarla dentro de una transacción: el candado evita que dos
 * reservas simultáneas de la misma persona creen dos fichas.
 */
export async function findOrCreatePatient(
  tx: Prisma.TransactionClient,
  tenantId: string,
  person: { name: string; phone: string },
): Promise<PatientRef> {
  const lockKey = `paciente:${tenantId}:${phoneDigits(person.phone)}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;

  const samePhone = await findPatientsByPhones(tx, tenantId, [person.phone]);
  const existing = samePhone.find((p) => isSameName(p.name, person.name));
  if (existing) return { id: existing.id, name: existing.name };

  return tx.patient.create({
    data: {
      name: person.name,
      phone: person.phone,
      tenantPatients: { create: { tenantId } },
    },
    select: { id: true, name: true },
  });
}
