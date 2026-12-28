import { IsBoolean, IsEmail, IsOptional } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CheckEmailDto {
  @ApiProperty({ example: 'maria@consultorio.com' })
  @IsEmail({}, { message: 'El correo no es válido' })
  email: string;
}

export class InviteStaffDto extends CheckEmailDto {
  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  canManageSchedule?: boolean;
}
