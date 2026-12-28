import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AppointmentStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { isValidPhoneRD } from '../../common/utils/phone.util';
import { todayRDDate } from '../../common/utils/timezone.util';

/** Los 10 dígitos del número, sin guiones ni el 1 inicial. */
function phoneDigits(phone: string): string {
  return phone.replace(/\D/g, '').slice(-10);
}

@Injectable()
export class PatientsService {
  constructor(private readonly prisma: PrismaService) {}

  async findOrCreate(phone: string, name?: string) {
    let patient = await this.prisma.patient.findUnique({
      where: { phone },
    });

    if (!patient) {
      patient = await this.prisma.patient.create({
        data: {
          phone,
          name: name ?? 'Paciente',
        },
      });
    } else if (name && patient.name === 'Paciente') {
      patient = await this.prisma.patient.update({
        where: { id: patient.id },
        data: { name },
      });
    }

    return patient;
  }

  async findOrCreateTenantPatient(tenantId: string, patientId: string) {
    let tp = await this.prisma.tenantPatient.findUnique({
      where: {
        tenantId_patientId: { tenantId, patientId },
      },
    });

    if (!tp) {
      tp = await this.prisma.tenantPatient.create({
        data: { tenantId, patientId },
      });
    }

    return tp;
  }

  /**
   * Lista paginada de pacientes del consultorio.
   *
   * El orden es `updatedAt desc` de la relación tenant-paciente, que en la
   * práctica es "actividad más reciente": reservar una cita hace upsert de esa
   * fila y le mueve la fecha.
   *
   * Antes esta función reordenaba el resultado por `lastVisit` DESPUÉS de
   * paginar, así que cada página venía ordenada por su cuenta y un paciente de
   * la página 2 podía tener una visita más reciente que uno de la página 1.
   * Sin paginado en pantalla el detalle pasaba inadvertido; con paginado se ve.
   * Se quitó ese reordenamiento: el orden es uno solo y vale para toda la lista.
   */
  async listByTenant(tenantId: string, search?: string, page = 1, limit = 20) {
    // Sin techo, un `?limit=100000` traería la tabla entera de un golpe.
    limit = Math.min(Math.max(Number.isFinite(limit) ? limit : 20, 1), 100);
    page = Math.max(Number.isFinite(page) ? page : 1, 1);
    const skip = (page - 1) * limit;

    const where: any = { tenantId };

    if (search) {
      where.patient = {
        OR: [
          { name: { contains: search, mode: 'insensitive' } },
          { phone: { contains: search } },
        ],
      };
    }

    const [tenantPatients, total] = await Promise.all([
      this.prisma.tenantPatient.findMany({
        where,
        include: {
          patient: {
            select: { id: true, name: true, phone: true, email: true },
          },
        },
        skip,
        take: limit,
        orderBy: { updatedAt: 'desc' },
      }),
      this.prisma.tenantPatient.count({ where }),
    ]);

    // Get appointment stats for each patient
    const patientIds = tenantPatients.map((tp) => tp.patientId);

    const appointmentStats = await this.prisma.appointment.groupBy({
      by: ['patientId'],
      where: {
        tenantId,
        patientId: { in: patientIds },
      },
      _count: { id: true },
      _max: { date: true },
    });

    const statsMap = new Map(
      appointmentStats.map((s) => [
        s.patientId,
        { totalAppointments: s._count.id, lastVisit: s._max.date },
      ]),
    );

    const patients = tenantPatients.map((tp) => {
      const stats = statsMap.get(tp.patientId);
      return {
        id: tp.patient.id,
        tenantPatientId: tp.id,
        name: tp.patient.name,
        phone: tp.patient.phone,
        email: tp.patient.email,
        notes: tp.notes,
        insurance: tp.insurance,
        isVip: tp.isVip,
        totalAppointments: stats?.totalAppointments ?? 0,
        lastVisit: stats?.lastVisit ?? null,
      };
    });

    return {
      data: {
        patients,
        total,
        page,
        limit,
        totalPages: Math.max(Math.ceil(total / limit), 1),
      },
      message: 'Pacientes obtenidos',
    };
  }

  async findById(patientId: string, tenantId: string) {
    const tp = await this.prisma.tenantPatient.findUnique({
      where: {
        tenantId_patientId: { tenantId, patientId },
      },
      include: {
        patient: true,
      },
    });

    if (!tp) {
      throw new NotFoundException('Paciente no encontrado en este consultorio');
    }

    // Get recent appointments
    const appointments = await this.prisma.appointment.findMany({
      where: { tenantId, patientId },
      orderBy: { date: 'desc' },
      take: 20,
      select: {
        id: true,
        date: true,
        startTime: true,
        status: true,
        notes: true,
      },
    });

    return {
      data: {
        id: tp.patient.id,
        tenantPatientId: tp.id,
        name: tp.patient.name,
        phone: tp.patient.phone,
        email: tp.patient.email,
        cedula: tp.patient.cedula,
        dateOfBirth: tp.patient.dateOfBirth,
        gender: tp.patient.gender,
        address: tp.patient.address,
        notes: tp.notes,
        insurance: tp.insurance,
        isVip: tp.isVip,
        // Antecedentes (Plan Pro)
        bloodType: tp.bloodType,
        allergies: tp.allergies,
        chronicConditions: tp.chronicConditions,
        currentMedications: tp.currentMedications,
        surgeries: tp.surgeries,
        familyHistory: tp.familyHistory,
        appointments,
      },
      message: 'Paciente obtenido',
    };
  }

  async updateMedicalHistory(
    patientId: string,
    tenantId: string,
    data: {
      bloodType?: string | null;
      allergies?: string | null;
      chronicConditions?: string | null;
      currentMedications?: string | null;
      surgeries?: string | null;
      familyHistory?: string | null;
      address?: string | null;
      cedula?: string | null;
      dateOfBirth?: string | null;
      gender?: string | null;
    },
  ) {
    const tp = await this.prisma.tenantPatient.findUnique({
      where: { tenantId_patientId: { tenantId, patientId } },
    });
    if (!tp) throw new NotFoundException('Paciente no encontrado en este consultorio');

    // Campos de TenantPatient (antecedentes)
    const tpUpdate: Record<string, unknown> = {};
    for (const key of [
      'bloodType',
      'allergies',
      'chronicConditions',
      'currentMedications',
      'surgeries',
      'familyHistory',
    ] as const) {
      if (data[key] !== undefined) tpUpdate[key] = data[key];
    }

    // Campos del Patient global (demográficos)
    const patientUpdate: Record<string, unknown> = {};
    if (data.address !== undefined) patientUpdate.address = data.address;
    if (data.cedula !== undefined) patientUpdate.cedula = data.cedula;
    if (data.gender !== undefined) patientUpdate.gender = data.gender;
    if (data.dateOfBirth !== undefined) {
      patientUpdate.dateOfBirth = data.dateOfBirth ? new Date(data.dateOfBirth) : null;
    }

    await this.prisma.$transaction([
      this.prisma.tenantPatient.update({
        where: { id: tp.id },
        data: tpUpdate,
      }),
      ...(Object.keys(patientUpdate).length > 0
        ? [this.prisma.patient.update({ where: { id: patientId }, data: patientUpdate })]
        : []),
    ]);

    return this.findById(patientId, tenantId);
  }

  async getTimeline(patientId: string, tenantId: string) {
    const tp = await this.prisma.tenantPatient.findUnique({
      where: { tenantId_patientId: { tenantId, patientId } },
    });
    if (!tp) throw new NotFoundException('Paciente no encontrado en este consultorio');

    const appointments = await this.prisma.appointment.findMany({
      where: { tenantId, patientId },
      orderBy: { date: 'desc' },
      include: {
        consultationNote: {
          select: { assessment: true, plan: true, subjective: true },
        },
        prescription: { select: { items: true, notes: true } },
        vitalSigns: {
          select: {
            bloodPressureSys: true,
            bloodPressureDia: true,
            heartRate: true,
            temperature: true,
            weight: true,
          },
        },
      },
    });

    const timeline = appointments.map((a) => ({
      appointmentId: a.id,
      date: a.date,
      status: a.status,
      reason: a.reason,
      diagnosis: a.consultationNote?.assessment ?? null,
      reasonText: a.consultationNote?.subjective ?? null,
      plan: a.consultationNote?.plan ?? null,
      hasPrescription:
        !!a.prescription &&
        (((a.prescription.items as unknown as unknown[])?.length ?? 0) > 0 ||
          !!a.prescription.notes),
      hasVitals: !!a.vitalSigns,
      vitalsSummary: a.vitalSigns
        ? {
            bp:
              a.vitalSigns.bloodPressureSys != null && a.vitalSigns.bloodPressureDia != null
                ? `${a.vitalSigns.bloodPressureSys}/${a.vitalSigns.bloodPressureDia}`
                : null,
            hr: a.vitalSigns.heartRate,
            weight: a.vitalSigns.weight,
            temp: a.vitalSigns.temperature,
          }
        : null,
    }));

    return { data: { timeline }, message: 'Línea de tiempo del paciente' };
  }

  async findByPhone(phone: string) {
    const patient = await this.prisma.patient.findUnique({
      where: { phone },
    });

    if (!patient) {
      throw new NotFoundException('Paciente no encontrado');
    }

    return patient;
  }

  async search(tenantId: string, query: string) {
    return this.listByTenant(tenantId, query, 1, 20);
  }

  async getAppointmentHistory(patientId: string, tenantId: string) {
    const tp = await this.prisma.tenantPatient.findUnique({
      where: {
        tenantId_patientId: { tenantId, patientId },
      },
    });

    if (!tp) {
      throw new NotFoundException('Paciente no encontrado en este consultorio');
    }

    const appointments = await this.prisma.appointment.findMany({
      where: { tenantId, patientId },
      orderBy: { date: 'desc' },
      select: {
        id: true,
        date: true,
        startTime: true,
        status: true,
        notes: true,
      },
    });

    return {
      data: { appointments },
      message: 'Historial de citas obtenido',
    };
  }

  async update(patientId: string, tenantId: string, data: { notes?: string; insurance?: string; isVip?: boolean }) {
    const tp = await this.prisma.tenantPatient.findUnique({
      where: {
        tenantId_patientId: { tenantId, patientId },
      },
    });

    if (!tp) {
      throw new NotFoundException('Paciente no encontrado en este consultorio');
    }

    const updated = await this.prisma.tenantPatient.update({
      where: { id: tp.id },
      data: {
        notes: data.notes !== undefined ? data.notes : undefined,
        insurance: data.insurance !== undefined ? data.insurance : undefined,
        isVip: data.isVip !== undefined ? data.isVip : undefined,
      },
      include: { patient: true },
    });

    return {
      data: {
        id: updated.patient.id,
        tenantPatientId: updated.id,
        name: updated.patient.name,
        phone: updated.patient.phone,
        email: updated.patient.email,
        notes: updated.notes,
        insurance: updated.insurance,
        isVip: updated.isVip,
      },
      message: 'Paciente actualizado',
    };
  }

  /**
   * Datos NO clínicos del paciente (demografía + ARS + nº afiliado).
   * Accesible para la secretaria — no incluye antecedentes ni diagnósticos.
   */
  async getBasic(patientId: string, tenantId: string) {
    const tp = await this.prisma.tenantPatient.findUnique({
      where: { tenantId_patientId: { tenantId, patientId } },
      include: {
        patient: true,
        insuranceRef: { select: { id: true, name: true, shortName: true } },
      },
    });

    if (!tp) {
      throw new NotFoundException('Paciente no encontrado en este consultorio');
    }

    const appointments = await this.prisma.appointment.findMany({
      where: { tenantId, patientId },
      orderBy: { date: 'desc' },
      take: 20,
      select: { id: true, date: true, startTime: true, status: true, reason: true },
    });

    return {
      data: {
        id: tp.patient.id,
        tenantPatientId: tp.id,
        name: tp.patient.name,
        phone: tp.patient.phone,
        phoneEditable: !(await this.isInAnotherTenant(patientId, tenantId)),
        email: tp.patient.email,
        cedula: tp.patient.cedula,
        dateOfBirth: tp.patient.dateOfBirth,
        gender: tp.patient.gender,
        address: tp.patient.address,
        notes: tp.notes,
        isVip: tp.isVip,
        insuranceId: tp.insuranceId,
        insurance: tp.insuranceRef ?? null,
        insuranceLegacy: tp.insurance,
        affiliateNumber: tp.affiliateNumber,
        appointments,
      },
      message: 'Datos básicos del paciente',
    };
  }

  private async isInAnotherTenant(patientId: string, tenantId: string) {
    const others = await this.prisma.tenantPatient.count({
      where: { patientId, tenantId: { not: tenantId } },
    });
    return others > 0;
  }

  /**
   * El teléfono identifica al paciente en TODO el sistema: con él se le
   * reconoce al reservar en cualquier consultorio.
   */
  private async assertPhoneCanChange(
    patientId: string,
    tenantId: string,
    currentPhone: string,
    newPhone: string,
  ) {
    if (!isValidPhoneRD(newPhone)) {
      throw new BadRequestException(
        'Teléfono inválido. Usa el formato dominicano: 809-000-0000',
      );
    }
    if (await this.isInAnotherTenant(patientId, tenantId)) {
      throw new ConflictException(
        'El teléfono no se puede cambiar desde aquí: el paciente también está registrado en otro consultorio',
      );
    }

    const digits = phoneDigits(newPhone);
    if (digits === phoneDigits(currentPhone)) return; // solo cambió el formato

    // Se comparan los dígitos: "809-555-1234" y "8095551234" son el mismo número.
    const owners = await this.prisma.$queryRaw<{ name: string; here: boolean }[]>`
      SELECT p.name, EXISTS (
        SELECT 1 FROM tenant_patients tp
        WHERE tp.patient_id = p.id AND tp.tenant_id = ${tenantId}
      ) AS here
      FROM patients p
      WHERE p.id <> ${patientId}
        AND right(regexp_replace(p.phone, '[^0-9]', '', 'g'), 10) = ${digits}
      ORDER BY here DESC
      LIMIT 1`;
    if (owners.length > 0) {
      // El nombre solo se dice si es paciente de este mismo consultorio.
      throw new ConflictException(
        owners[0].here
          ? `Ese teléfono ya es de otro paciente: ${owners[0].name}`
          : 'Ese teléfono ya está registrado a nombre de otro paciente',
      );
    }
  }

  /** Editar datos NO clínicos (doctor y secretaria). */
  async updateBasic(
    patientId: string,
    tenantId: string,
    data: {
      name?: string;
      phone?: string;
      cedula?: string | null;
      dateOfBirth?: string | null;
      gender?: string | null;
      address?: string | null;
      insuranceId?: string | null;
      affiliateNumber?: string | null;
      notes?: string | null;
      isVip?: boolean;
    },
  ) {
    const tp = await this.prisma.tenantPatient.findUnique({
      where: { tenantId_patientId: { tenantId, patientId } },
      include: { patient: { select: { phone: true } } },
    });
    if (!tp) {
      throw new NotFoundException('Paciente no encontrado en este consultorio');
    }

    const phoneChanges =
      data.phone !== undefined && data.phone !== tp.patient.phone;
    if (phoneChanges) {
      await this.assertPhoneCanChange(
        patientId,
        tenantId,
        tp.patient.phone,
        data.phone!,
      );
    }

    // Validar la ARS si se envía un id
    if (data.insuranceId) {
      const ars = await this.prisma.insurance.findUnique({
        where: { id: data.insuranceId },
      });
      if (!ars) throw new BadRequestException('ARS inválida');
    }

    // Campos del Patient global (demografía)
    const patientUpdate: Record<string, unknown> = {};
    if (data.name !== undefined) patientUpdate.name = data.name;
    if (phoneChanges) patientUpdate.phone = data.phone;
    if (data.cedula !== undefined) patientUpdate.cedula = data.cedula;
    if (data.address !== undefined) patientUpdate.address = data.address;
    if (data.gender !== undefined) patientUpdate.gender = data.gender;
    if (data.dateOfBirth !== undefined) {
      patientUpdate.dateOfBirth = data.dateOfBirth
        ? new Date(data.dateOfBirth)
        : null;
    }

    // Campos del TenantPatient (relación con el consultorio)
    const tpUpdate: Record<string, unknown> = {};
    if (data.insuranceId !== undefined) tpUpdate.insuranceId = data.insuranceId;
    if (data.affiliateNumber !== undefined)
      tpUpdate.affiliateNumber = data.affiliateNumber;
    if (data.notes !== undefined) tpUpdate.notes = data.notes;
    if (data.isVip !== undefined) tpUpdate.isVip = data.isVip;

    await this.prisma.$transaction([
      ...(Object.keys(tpUpdate).length > 0
        ? [this.prisma.tenantPatient.update({ where: { id: tp.id }, data: tpUpdate })]
        : []),
      ...(Object.keys(patientUpdate).length > 0
        ? [this.prisma.patient.update({ where: { id: patientId }, data: patientUpdate })]
        : []),
    ]);

    return this.getBasic(patientId, tenantId);
  }

  // ── Eliminación ────────────────────────────────────────────────────

  /**
   * Citas que se pueden borrar: nadie fue atendido en ellas, no tienen cobro
   * ni nada clínico, y no están por ocurrir.
   */
  private deletableAppointments(
    patientId: string,
    tenantId: string,
  ): Prisma.AppointmentWhereInput {
    return {
      tenantId,
      patientId,
      OR: [
        {
          status: {
            in: [
              AppointmentStatus.CANCELLED_PATIENT,
              AppointmentStatus.CANCELLED_DOCTOR,
              AppointmentStatus.NO_SHOW,
            ],
          },
        },
        {
          status: {
            in: [AppointmentStatus.PENDING, AppointmentStatus.CONFIRMED],
          },
          date: { lt: todayRDDate() },
        },
      ],
      startedAt: null,
      completedAt: null,
      enteredConsultoryAt: null,
      payment: { is: null },
      consultationNote: { is: null },
      vitalSigns: { is: null },
      prescription: { is: null },
      review: { is: null },
    };
  }

  private async deletionStatus(
    db: Prisma.TransactionClient,
    patientId: string,
    tenantId: string,
  ) {
    const tp = await db.tenantPatient.findUnique({
      where: { tenantId_patientId: { tenantId, patientId } },
      include: { patient: { select: { name: true } } },
    });
    if (!tp) {
      throw new NotFoundException('Paciente no encontrado en este consultorio');
    }

    const mine = { tenantId, patientId };
    const [total, deletable, payments, open] = await Promise.all([
      db.appointment.count({ where: mine }),
      db.appointment.count({
        where: this.deletableAppointments(patientId, tenantId),
      }),
      db.consultationPayment.count({ where: mine }),
      db.appointment.count({
        where: {
          ...mine,
          date: { gte: todayRDDate() },
          startedAt: null,
          status: {
            in: [
              AppointmentStatus.PENDING,
              AppointmentStatus.CONFIRMED,
              AppointmentStatus.ARRIVED,
            ],
          },
        },
      }),
    ]);

    const hasMedicalHistory = [
      tp.bloodType,
      tp.allergies,
      tp.chronicConditions,
      tp.currentMedications,
      tp.surgeries,
      tp.familyHistory,
    ].some((value) => value?.trim());

    let reason: string | null = null;
    if (payments > 0) {
      reason = 'Tiene cobros registrados. Eliminarlo descuadraría la caja.';
    } else if (total - deletable > open) {
      reason = 'Ya vino al consultorio. Su expediente debe conservarse.';
    } else if (hasMedicalHistory) {
      reason = 'Tiene antecedentes médicos guardados en su ficha.';
    } else if (total > deletable) {
      reason = 'Tiene una cita pendiente. Cancélala primero.';
    }

    return { tenantPatientId: tp.id, name: tp.patient.name, total, reason };
  }

  async checkDeletion(patientId: string, tenantId: string) {
    const status = await this.deletionStatus(this.prisma, patientId, tenantId);
    return {
      data: {
        canDelete: status.reason === null,
        reason: status.reason,
        appointments: status.total,
      },
      message: 'Revisión para eliminar',
    };
  }

  /**
   * Quita al paciente de ESTE consultorio. Su registro global solo se borra si
   * ningún otro consultorio lo usa.
   */
  async remove(patientId: string, tenantId: string) {
    await this.prisma.$transaction(async (tx) => {
      const status = await this.deletionStatus(tx, patientId, tenantId);
      if (status.reason) throw new ConflictException(status.reason);

      await tx.notification.deleteMany({ where: { tenantId, patientId } });

      // Borrar una cita arrastra su cobro y sus notas. Por eso se repiten las
      // condiciones aquí: si algo cambió desde la revisión, no se borra nada.
      const deleted = await tx.appointment.deleteMany({
        where: this.deletableAppointments(patientId, tenantId),
      });
      if (deleted.count !== status.total) {
        throw new ConflictException(
          'Las citas del paciente acaban de cambiar. Intenta de nuevo.',
        );
      }
      await tx.tenantPatient.delete({ where: { id: status.tenantPatientId } });

      await tx.patient.deleteMany({
        where: {
          id: patientId,
          tenantPatients: { none: {} },
          appointments: { none: {} },
          notifications: { none: {} },
          reviews: { none: {} },
          smartReminders: { none: {} },
          payments: { none: {} },
        },
      });
    });

    return { data: { id: patientId }, message: 'Paciente eliminado' };
  }
}
