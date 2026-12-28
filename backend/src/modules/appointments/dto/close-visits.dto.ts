import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsString,
  ValidateNested,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

const VISIT_OUTCOMES = ['ATTENDED', 'LEFT', 'NO_SHOW'] as const;
/** ATTENDED: atendida. LEFT: llegó y se fue sin consulta. NO_SHOW: no asistió. */
export type VisitOutcome = (typeof VISIT_OUTCOMES)[number];

export class CloseVisitDto {
  @ApiProperty()
  @IsString()
  id: string;

  @ApiProperty({ enum: VISIT_OUTCOMES })
  @IsIn(VISIT_OUTCOMES, { message: 'Elige cómo terminó cada visita' })
  outcome: VisitOutcome;
}

export class CloseVisitsDto {
  @ApiProperty({ type: [CloseVisitDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'No hay visitas por cerrar' })
  @ArrayMaxSize(200)
  @ArrayUnique((v: CloseVisitDto) => v?.id)
  @ValidateNested({ each: true })
  @Type(() => CloseVisitDto)
  visits: CloseVisitDto[];
}
