import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import type { Request } from 'express';
import { isSessionRevoked } from '../session.util';
import { PrismaService } from '../../../database/prisma.service';

export interface JwtPayload {
  userId: string;
  tenantId: string;
  role: string;
  email: string;
  iat?: number;
}

/** Consultorio que la secretaria tiene elegido en esa pestaña. */
const OFFICE_HEADER = 'x-consultorio';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      passReqToCallback: true,
      secretOrKey: configService.get<string>('JWT_SECRET', 'changeme'),
    });
  }

  async validate(request: Request, payload: JwtPayload) {
    const user = await this.prisma.user.findUnique({
      where: { id: payload.userId },
      include: { staffMemberships: { where: { status: 'ACTIVE' } } },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Usuario no encontrado o inactivo');
    }
    if (isSessionRevoked(payload.iat, user.passwordChangedAt)) {
      throw new UnauthorizedException('La contraseña cambió. Inicia sesión.');
    }

    if (user.role === 'SECRETARY') {
      // Si el consultorio pedido no es suyo, o tiene varios y no dijo cuál, se
      // queda sin ninguno (TenantGuard responde 403). Elegir otro en silencio
      // haría que cobrara o citara en el consultorio equivocado.
      const requested = request.headers[OFFICE_HEADER];
      const offices = user.staffMemberships;
      const office = requested
        ? offices.find((m) => m.tenantId === requested)
        : offices.length === 1
          ? offices[0]
          : undefined;
      return {
        userId: user.id,
        tenantId: office?.tenantId ?? null,
        role: user.role,
        email: user.email,
        canManageSchedule: office?.canManageSchedule ?? false,
      };
    }

    return {
      userId: user.id,
      tenantId: user.tenantId,
      role: user.role,
      email: user.email,
      canManageSchedule: user.canManageSchedule,
    };
  }
}
