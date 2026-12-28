import { BadRequestException, ConflictException } from '@nestjs/common';
import { AppointmentStatus, Prisma } from '@prisma/client';
import { todayRDDate } from '../../common/utils/timezone.util';
import { CloseVisitDto, VisitOutcome } from './dto/close-visits.dto';

/**
 * Visitas abiertas: citas de hoy o de días pasados a las que nadie les puso un
 * final. Las cierra una persona, nunca el sistema solo: adivinar marcaría como
 * "No asistió" a alguien que sí fue.
 */

const OPEN_STATUSES: AppointmentStatus[] = [
  'PENDING',
  'CONFIRMED',
  'ARRIVED',
  'IN_PROGRESS',
];

const VISIT_SELECT = {
  id: true,
  date: true,
  status: true,
  patient: { select: { name: true } },
  payment: { select: { id: true } },
  consultationNote: { select: { id: true } },
} as const;

type VisitRow = Prisma.AppointmentGetPayload<{ select: typeof VISIT_SELECT }>;

/** Finales posibles, y el que se sugiere (null: tiene que decidirlo alguien). */
function outcomesFor(visit: VisitRow): {
  options: VisitOutcome[];
  suggested: VisitOutcome | null;
} {
  // Con cobro o nota médica, la consulta ocurrió: no puede quedar cancelada.
  if (visit.payment || visit.consultationNote) {
    return { options: ['ATTENDED'], suggested: 'ATTENDED' };
  }
  if (visit.status === 'IN_PROGRESS') {
    return { options: ['ATTENDED', 'LEFT'], suggested: 'ATTENDED' };
  }
  if (visit.status === 'ARRIVED') {
    return { options: ['ATTENDED', 'LEFT'], suggested: null };
  }
  return { options: ['NO_SHOW', 'ATTENDED'], suggested: 'NO_SHOW' };
}

/** Las de un día, o las de todos los días anteriores a hoy. */
export async function findOpenVisits(
  db: Prisma.TransactionClient,
  tenantId: string,
  date?: Date,
) {
  const visits = await db.appointment.findMany({
    where: {
      tenantId,
      status: { in: OPEN_STATUSES },
      date: date ?? { lt: todayRDDate() },
    },
    select: VISIT_SELECT,
    orderBy: [{ date: 'desc' }, { queuePosition: 'asc' }, { id: 'asc' }],
    take: 200,
  });

  return visits.map((visit) => ({
    id: visit.id,
    date: visit.date,
    status: visit.status,
    patientName: visit.patient.name,
    paid: visit.payment !== null,
    ...outcomesFor(visit),
  }));
}

/** Aplica los finales elegidos. Todo o nada: debe correr en una transacción. */
export async function closeVisits(
  tx: Prisma.TransactionClient,
  tenantId: string,
  choices: CloseVisitDto[],
  date?: Date,
) {
  if (choices.length === 0) return;

  const today = todayRDDate();
  const visits = await tx.appointment.findMany({
    where: {
      id: { in: choices.map((c) => c.id) },
      tenantId,
      status: { in: OPEN_STATUSES },
      date: date ?? { lte: today },
    },
    select: VISIT_SELECT,
  });
  const byId = new Map(visits.map((v) => [v.id, v]));

  for (const { id, outcome } of choices) {
    const visit = byId.get(id);
    if (!visit) throw changedError();
    if (!outcomesFor(visit).options.includes(outcome)) {
      throw new BadRequestException(
        `Ese final no corresponde a la visita de ${visit.patient.name}`,
      );
    }

    // La hora real solo se conoce si se cierra el mismo día.
    const isToday = visit.date.getTime() === today.getTime();
    const data: Record<VisitOutcome, Prisma.AppointmentUpdateManyMutationInput> = {
      ATTENDED: {
        status: 'COMPLETED',
        ...(isToday ? { completedAt: new Date() } : {}),
      },
      LEFT: {
        status: 'CANCELLED_PATIENT',
        cancelReason: 'Se fue sin consulta',
      },
      NO_SHOW: { status: 'NO_SHOW' },
    };

    // Condicional: otra persona pudo cambiarla en ese instante.
    const { count } = await tx.appointment.updateMany({
      where: { id, status: visit.status },
      data: data[outcome],
    });
    if (count === 0) throw changedError();
  }
}

function changedError() {
  return new ConflictException(
    'Una de las visitas cambió mientras tanto. Revisa la lista de nuevo.',
  );
}
