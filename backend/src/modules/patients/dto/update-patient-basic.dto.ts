import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

/** Se puede omitir, pero no enviar null: son columnas obligatorias. */
const isSent = (_: unknown, value: unknown) => value !== undefined;

/**
 * Datos NO clínicos del paciente: los editan el doctor y la secretaria.
 * (Los antecedentes médicos van por otro endpoint, solo para el doctor.)
 */
export class UpdatePatientBasicDto {
  @ApiPropertyOptional()
  @ValidateIf(isSent)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Escribe el nombre del paciente' })
  @IsNotEmpty({ message: 'Escribe el nombre del paciente' })
  @MaxLength(200, { message: 'El nombre es demasiado largo' })
  name?: string;

  @ApiPropertyOptional({ example: '809-555-1234' })
  @ValidateIf(isSent)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Escribe el teléfono del paciente' })
  @MaxLength(20, { message: 'El teléfono es demasiado largo' })
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20)
  cedula?: string | null;

  @ApiPropertyOptional({ description: 'Fecha de nacimiento (ISO o null)' })
  @IsOptional()
  @IsString()
  dateOfBirth?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(10)
  gender?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string | null;

  @ApiPropertyOptional({ description: 'ID de la ARS del paciente' })
  @IsOptional()
  @IsString()
  insuranceId?: string | null;

  @ApiPropertyOptional({ description: 'Número de afiliado / contrato de la ARS' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  affiliateNumber?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isVip?: boolean;
}
