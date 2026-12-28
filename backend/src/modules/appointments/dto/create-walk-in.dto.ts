import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AppointmentReasonEnum } from './book-appointment.dto';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateWalkInDto {
  @ApiPropertyOptional({
    description: 'Paciente ya registrado que eligió la secretaria',
  })
  @IsOptional()
  @IsString()
  patientId?: string;

  @ApiProperty({ example: 'María López' })
  @Transform(trim)
  @IsString({ message: 'Escribe el nombre del paciente' })
  @IsNotEmpty({ message: 'Escribe el nombre del paciente' })
  @MaxLength(200, { message: 'El nombre es demasiado largo' })
  patientName: string;

  @ApiProperty({ example: '809-555-1234' })
  @Transform(trim)
  @IsString({ message: 'Escribe el teléfono' })
  @IsNotEmpty({ message: 'Escribe el teléfono' })
  @MaxLength(20, { message: 'El teléfono es demasiado largo' })
  patientPhone: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiPropertyOptional({ enum: AppointmentReasonEnum })
  @IsOptional()
  @IsEnum(AppointmentReasonEnum, { message: 'El motivo no es válido' })
  reason?: AppointmentReasonEnum;
}
