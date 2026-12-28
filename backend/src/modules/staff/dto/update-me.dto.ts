import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength, ValidateIf } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

/** Se puede omitir, pero no enviar null. */
const isSent = (_: unknown, value: unknown) => value !== undefined;

/** Lo que la secretaria puede cambiar de su propia cuenta. */
export class UpdateMeDto {
  @ApiPropertyOptional({ example: 'María Pérez' })
  @ValidateIf(isSent)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Escribe tu nombre' })
  @IsNotEmpty({ message: 'Escribe tu nombre' })
  @MaxLength(200, { message: 'El nombre es demasiado largo' })
  name?: string;

  @ApiPropertyOptional({
    example: '809-555-1234',
    description: 'Vacío para quitarlo',
  })
  @ValidateIf(isSent)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'El teléfono no es válido' })
  @MaxLength(20, { message: 'El teléfono es demasiado largo' })
  phone?: string;
}
