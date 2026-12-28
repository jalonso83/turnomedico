import { Transform } from 'class-transformer';
import { IsEnum, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export enum AppointmentReasonEnum {
  CONSULTATION = 'CONSULTATION',
  RESULTS_DELIVERY = 'RESULTS_DELIVERY',
}

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class BookAppointmentDto {
  @ApiProperty({ example: 'María López' })
  @Transform(trim)
  @IsString({ message: 'Escribe el nombre del paciente' })
  @IsNotEmpty({ message: 'Escribe el nombre del paciente' })
  @MaxLength(200, { message: 'El nombre es demasiado largo' })
  patientName: string;

  @ApiPropertyOptional({
    example: 'Carmen López',
    description: 'Quién reserva, si la cita es para otra persona',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Escribe el nombre de quien reserva' })
  @MaxLength(200, { message: 'El nombre es demasiado largo' })
  bookedByName?: string;

  @ApiProperty({ example: '+5491155559876' })
  @Transform(trim)
  @IsString({ message: 'Escribe el teléfono' })
  @IsNotEmpty({ message: 'Escribe el teléfono' })
  @MaxLength(20, { message: 'El teléfono es demasiado largo' })
  patientPhone: string;

  @ApiProperty({ example: '2026-04-15' })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must be YYYY-MM-DD format' })
  date: string;

  @ApiProperty({ enum: AppointmentReasonEnum, example: AppointmentReasonEnum.CONSULTATION })
  @IsEnum(AppointmentReasonEnum, {
    message: 'reason debe ser CONSULTATION o RESULTS_DELIVERY',
  })
  reason: AppointmentReasonEnum;

  // Opcional: el modelo actual es "por turno" — el paciente no escoge hora.
  // Si el doctor quiere ofrecer horarios específicos, se puede mandar HH:mm.
  @ApiPropertyOptional({ example: '09:00' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{2}:\d{2}$/, { message: 'startTime must be HH:mm format' })
  startTime?: string;
}
