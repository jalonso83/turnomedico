import { IsString, MaxLength, MinLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class ChangePasswordDto {
  @ApiProperty()
  @IsString({ message: 'Escribe tu contraseña actual' })
  currentPassword: string;

  @ApiProperty({ minLength: 8 })
  @IsString({ message: 'Escribe la contraseña nueva' })
  @MinLength(8, {
    message: 'La contraseña nueva debe tener al menos 8 caracteres',
  })
  @MaxLength(72, { message: 'La contraseña nueva es demasiado larga' })
  newPassword: string;
}
