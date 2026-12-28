import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CloseVisitDto } from '../../appointments/dto/close-visits.dto';

export class CloseCashDto {
  @ApiProperty({ example: '2026-08-10' })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date debe tener formato YYYY-MM-DD' })
  date: string;

  @ApiProperty({ description: 'Efectivo contado en la gaveta', example: 5400 })
  @IsNumber()
  @Min(0)
  cashCounted: number;

  @ApiPropertyOptional({ description: 'Explicación del descuadre, si lo hubo' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @ApiPropertyOptional({
    type: [CloseVisitDto],
    description: 'Cómo terminó cada visita del día que seguía abierta',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ArrayUnique((v: CloseVisitDto) => v?.id)
  @ValidateNested({ each: true })
  @Type(() => CloseVisitDto)
  visits?: CloseVisitDto[];
}
