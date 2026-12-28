import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, StaffStatus } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../database/prisma.service';
import { isValidPhoneRD } from '../../common/utils/phone.util';
import { sessionCutoff } from '../auth/session.util';
import { CreateStaffDto } from './dto/create-staff.dto';
import { InviteStaffDto } from './dto/invite-staff.dto';
import { UpdateMeDto } from './dto/update-me.dto';
import { UpdateStaffDto } from './dto/update-staff.dto';

/**
 * Una secretaria tiene UNA cuenta y puede trabajar en varios consultorios.
 * Cada médico administra solo su vínculo (StaffMembership): el estado y el
 * permiso de horario. Ningún médico ve con quién más trabaja.
 */

const MEMBERSHIP_SELECT = {
  status: true,
  canManageSchedule: true,
  createdAt: true,
  user: { select: { id: true, name: true, email: true, phone: true } },
} as const;

type StaffRow = Prisma.StaffMembershipGetPayload<{
  select: typeof MEMBERSHIP_SELECT;
}>;

/** Lo que ve el médico (nunca el hash de la contraseña). */
function toStaff({ user, ...membership }: StaffRow) {
  return {
    ...user,
    ...membership,
    isActive: membership.status === 'ACTIVE',
  };
}

const normalizeEmail = (email: string) => email.toLowerCase().trim();

@Injectable()
export class StaffService {
  constructor(private readonly prisma: PrismaService) {}

  /** Usuario logueado. Si es secretaria, sus consultorios e invitaciones. */
  async getMe(userId: string, canManageSchedule: boolean) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        passwordIsTemporary: true,
        staffMemberships: {
          where: { status: { in: ['ACTIVE', 'PENDING'] } },
          select: {
            id: true,
            status: true,
            canManageSchedule: true,
            tenant: { select: { id: true, name: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!user) {
      throw new NotFoundException('Usuario no encontrado');
    }

    const { staffMemberships, ...me } = user;
    return {
      data: {
        ...me,
        canManageSchedule,
        offices: staffMemberships
          .filter((m) => m.status === 'ACTIVE')
          .map((m) => ({
            id: m.tenant.id,
            name: m.tenant.name,
            canManageSchedule: m.canManageSchedule,
          })),
        invitations: staffMemberships
          .filter((m) => m.status === 'PENDING')
          .map((m) => ({ id: m.id, officeName: m.tenant.name })),
      },
    };
  }

  /** La secretaria edita sus datos. El médico tiene su propio perfil. */
  async updateMe(userId: string, dto: UpdateMeDto) {
    if (dto.phone && !isValidPhoneRD(dto.phone)) {
      throw new BadRequestException(
        'El teléfono debe ser de 10 dígitos y empezar con 809, 829 o 849',
      );
    }

    const { count } = await this.prisma.user.updateMany({
      where: { id: userId, role: 'SECRETARY' },
      data: {
        name: dto.name,
        phone: dto.phone === '' ? null : dto.phone,
      },
    });
    if (count === 0) {
      throw new ForbiddenException('Esta página es solo para secretarias');
    }

    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { name: true, phone: true },
    });
    return { data: user, message: 'Datos guardados' };
  }

  /**
   * Ella misma se retira de un consultorio. El vínculo queda inactivo, igual
   * que cuando la desactiva el médico, y él puede volver a activarla.
   */
  async leaveOffice(userId: string, tenantId: string) {
    const { count } = await this.prisma.staffMembership.updateMany({
      where: { userId, tenantId, status: 'ACTIVE' },
      data: { status: 'INACTIVE' },
    });
    if (count === 0) {
      throw new NotFoundException('Ya no trabajas en ese consultorio');
    }
    return { data: { officeId: tenantId }, message: 'Consultorio retirado' };
  }

  /** Lista las secretarias del consultorio. */
  async list(tenantId: string) {
    const staff = await this.prisma.staffMembership.findMany({
      where: { tenantId },
      select: MEMBERSHIP_SELECT,
      orderBy: { createdAt: 'asc' },
    });

    return { data: staff.map(toStaff) };
  }

  /** ¿Ese correo ya tiene cuenta de secretaria? Falla si no se puede agregar. */
  async checkEmail(tenantId: string, email: string) {
    const existing = await this.findInvitable(tenantId, email);
    return { data: { hasAccount: existing !== null } };
  }

  /** El doctor crea la cuenta de su secretaria. */
  async create(tenantId: string, dto: CreateStaffDto) {
    const email = normalizeEmail(dto.email);

    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('Ya existe una cuenta con este correo');
    }

    await this.assertQuota(tenantId);

    const passwordHash = await bcrypt.hash(dto.password, 10);

    const membership = await this.prisma.staffMembership.create({
      data: {
        status: 'ACTIVE',
        canManageSchedule: dto.canManageSchedule ?? true,
        tenant: { connect: { id: tenantId } },
        user: {
          create: {
            tenantId,
            email,
            passwordHash,
            passwordIsTemporary: true,
            role: 'SECRETARY',
            name: dto.name.trim(),
            phone: dto.phone,
          },
        },
      },
      select: MEMBERSHIP_SELECT,
    });

    return { data: toStaff(membership), message: 'Secretaria creada' };
  }

  /** Invita a una secretaria que ya tiene cuenta. No tiene acceso hasta aceptar. */
  async invite(tenantId: string, dto: InviteStaffDto) {
    const user = await this.findInvitable(tenantId, dto.email);
    if (!user) {
      throw new NotFoundException('Ese correo todavía no tiene cuenta');
    }

    await this.assertQuota(tenantId);

    const membership = await this.prisma.staffMembership.create({
      data: {
        tenantId,
        userId: user.id,
        status: 'PENDING',
        canManageSchedule: dto.canManageSchedule ?? true,
      },
      select: MEMBERSHIP_SELECT,
    });

    return { data: toStaff(membership), message: 'Invitación enviada' };
  }

  async acceptInvitation(userId: string, id: string) {
    const invitation = await this.findInvitation(userId, id);

    // Quien le creó la cuenta conoce la contraseña temporal: con ella podría
    // entrar a los datos del médico que invita.
    if (invitation.user.passwordIsTemporary) {
      throw new ForbiddenException(
        'Antes de aceptar, cambia tu contraseña por una que solo tú sepas',
      );
    }

    await this.setPendingToActive(id);
    return { data: { officeId: invitation.tenantId }, message: 'Aceptada' };
  }

  async rejectInvitation(userId: string, id: string) {
    await this.findInvitation(userId, id);
    await this.prisma.staffMembership.deleteMany({
      where: { id, status: 'PENDING' },
    });
    return { data: { id }, message: 'Invitación rechazada' };
  }

  /** Editar permisos/estado/contraseña de una secretaria. */
  async update(tenantId: string, id: string, dto: UpdateStaffDto) {
    const target = await this.findMembership(tenantId, id);

    // El nombre, el teléfono y la contraseña son de la cuenta, no del vínculo.
    const account: Prisma.UserUpdateInput = {};
    if (dto.name !== undefined) account.name = dto.name.trim();
    if (dto.phone !== undefined) account.phone = dto.phone;
    if (dto.password !== undefined) {
      account.passwordHash = await bcrypt.hash(dto.password, 10);
      account.passwordIsTemporary = true;
      account.passwordChangedAt = sessionCutoff();
      account.refreshToken = null;
    }
    const changesAccount = Object.keys(account).length > 0;
    if (changesAccount) await this.assertOwnsAccount(tenantId, target);

    let status: StaffStatus | undefined;
    if (dto.isActive !== undefined) {
      // Solo ella puede aceptar: el médico no puede activar una invitación.
      if (target.status === 'PENDING') {
        throw new ConflictException('Todavía no ha aceptado la invitación');
      }
      status = dto.isActive ? 'ACTIVE' : 'INACTIVE';
      if (dto.isActive && target.status !== 'ACTIVE') {
        await this.assertQuota(tenantId);
      }
    }

    const membership = await this.prisma.staffMembership.update({
      where: { id: target.id },
      data: {
        status,
        canManageSchedule: dto.canManageSchedule,
        ...(changesAccount ? { user: { update: account } } : {}),
      },
      select: MEMBERSHIP_SELECT,
    });

    return { data: toStaff(membership), message: 'Secretaria actualizada' };
  }

  /** La desactiva en este consultorio, o cancela su invitación. */
  async remove(tenantId: string, id: string) {
    const target = await this.findMembership(tenantId, id);

    if (target.status === 'PENDING') {
      await this.prisma.staffMembership.deleteMany({
        where: { id: target.id, status: 'PENDING' },
      });
      return { data: { id }, message: 'Invitación cancelada' };
    }

    const membership = await this.prisma.staffMembership.update({
      where: { id: target.id },
      data: { status: 'INACTIVE' },
      select: MEMBERSHIP_SELECT,
    });

    return { data: toStaff(membership), message: 'Secretaria desactivada' };
  }

  /** La cuenta que se puede invitar, o null si hay que crearla. */
  private async findInvitable(tenantId: string, email: string) {
    const user = await this.prisma.user.findUnique({
      where: { email: normalizeEmail(email) },
      select: {
        id: true,
        role: true,
        staffMemberships: { where: { tenantId }, select: { status: true } },
      },
    });
    if (!user) return null;

    if (user.role !== 'SECRETARY') {
      throw new ConflictException(
        'Ese correo es de una cuenta que no es de secretaria. Usa otro correo.',
      );
    }

    const current = user.staffMemberships[0]?.status;
    if (current) {
      const reason: Record<StaffStatus, string> = {
        ACTIVE: 'Esa secretaria ya está en tu equipo',
        PENDING: 'Ya la invitaste. Falta que ella acepte.',
        INACTIVE: 'Esa secretaria está inactiva en tu equipo. Reactívala.',
      };
      throw new ConflictException(reason[current]);
    }
    return user;
  }

  private async findInvitation(userId: string, id: string) {
    const invitation = await this.prisma.staffMembership.findFirst({
      where: { id, userId, status: 'PENDING' },
      select: {
        tenantId: true,
        user: { select: { passwordIsTemporary: true } },
      },
    });
    if (!invitation) {
      throw new NotFoundException('Esa invitación ya no está disponible');
    }
    return invitation;
  }

  /** Condicional: el médico pudo cancelarla en ese mismo instante. */
  private async setPendingToActive(id: string) {
    const { count } = await this.prisma.staffMembership.updateMany({
      where: { id, status: 'PENDING' },
      data: { status: 'ACTIVE' },
    });
    if (count === 0) {
      throw new NotFoundException('Esa invitación ya no está disponible');
    }
  }

  /** Verifica que la secretaria pertenezca a este consultorio. */
  private async findMembership(tenantId: string, userId: string) {
    const membership = await this.prisma.staffMembership.findUnique({
      where: { userId_tenantId: { userId, tenantId } },
      select: { id: true, userId: true, status: true },
    });

    if (!membership) {
      throw new NotFoundException('Secretaria no encontrada');
    }

    return membership;
  }

  /**
   * El médico solo puede tocar la cuenta si ella trabaja únicamente con él.
   * Cuentan también los vínculos inactivos e invitaciones: con la contraseña
   * en la mano, podría esperar a que el otro médico la reactive.
   */
  private async assertOwnsAccount(
    tenantId: string,
    target: { userId: string; status: StaffStatus },
  ) {
    const others = await this.prisma.staffMembership.count({
      where: { userId: target.userId, tenantId: { not: tenantId } },
    });
    if (others > 0 || target.status === 'PENDING') {
      throw new ForbiddenException(
        'Solo ella puede cambiar los datos y la contraseña de su cuenta',
      );
    }
  }

  /** Límite de secretarias del plan. Las invitaciones pendientes cuentan. */
  private async assertQuota(tenantId: string) {
    const subscription = await this.prisma.subscription.findUnique({
      where: { tenantId },
      include: { plan: true },
    });
    const max = subscription?.plan?.maxSecretaries ?? 1;

    const used = await this.prisma.staffMembership.count({
      where: { tenantId, status: { in: ['ACTIVE', 'PENDING'] } },
    });

    if (used >= max) {
      throw new ForbiddenException(
        `Tu plan permite hasta ${max} secretaria(s) activa(s). Desactiva una o actualiza tu plan.`,
      );
    }
  }
}
