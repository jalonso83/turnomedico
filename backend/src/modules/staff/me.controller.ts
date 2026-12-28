import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UpdateMeDto } from './dto/update-me.dto';
import { StaffService } from './staff.service';

@ApiTags('Dashboard - Me')
@ApiBearerAuth()
// Sin TenantGuard: una secretaria recién invitada aún no tiene consultorio.
@UseGuards(JwtAuthGuard)
@Controller('dashboard/me')
export class MeController {
  constructor(private readonly staffService: StaffService) {}

  @Get()
  @ApiOperation({ summary: 'Datos del usuario logueado (rol y permisos)' })
  async me(
    @CurrentUser() user: { userId: string; canManageSchedule: boolean },
  ) {
    return this.staffService.getMe(user.userId, user.canManageSchedule);
  }

  @Patch()
  @ApiOperation({ summary: 'La secretaria edita su nombre y su teléfono' })
  async updateMe(
    @CurrentUser() user: { userId: string },
    @Body() dto: UpdateMeDto,
  ) {
    return this.staffService.updateMe(user.userId, dto);
  }

  @Delete('offices/:tenantId')
  @ApiOperation({ summary: 'La secretaria deja de trabajar en un consultorio' })
  async leaveOffice(
    @CurrentUser() user: { userId: string },
    @Param('tenantId') tenantId: string,
  ) {
    return this.staffService.leaveOffice(user.userId, tenantId);
  }

  @Post('invitations/:id/accept')
  @ApiOperation({ summary: 'Aceptar la invitación de un consultorio' })
  async accept(
    @CurrentUser() user: { userId: string },
    @Param('id') id: string,
  ) {
    return this.staffService.acceptInvitation(user.userId, id);
  }

  @Delete('invitations/:id')
  @ApiOperation({ summary: 'Rechazar la invitación de un consultorio' })
  async reject(
    @CurrentUser() user: { userId: string },
    @Param('id') id: string,
  ) {
    return this.staffService.rejectInvitation(user.userId, id);
  }
}
