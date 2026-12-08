// Nest framework
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

// Librerías externas
import {
  Max,
  Min,
  IsInt,
  Matches,
  IsString,
  IsNotEmpty,
  IsOptional,
} from 'class-validator';

export class CreateSettingDto {
  /* @ApiProperty({
    example: '10.00',
  })
  @IsString()
  @IsNotEmpty()
  @Matches(/^\d+(\.\d{1,2})?$/)
  commission: string; */

  @ApiProperty({
    example: 'Terminos y condiciones',
  })
  @IsString()
  @IsNotEmpty()
  terminos_y_condiciones: string;

  @ApiProperty({
    example: 'Politicas de privacidad',
  })
  @IsString()
  @IsNotEmpty()
  politicas_de_privacidad: string;

  //? ============================================================================================== */
  //?                                  Parámetros de la app                                          */
  //? ============================================================================================== */

  //! celular de Bolivia: 8 dígitos que empiezan con 6 o 7
  @ApiPropertyOptional({ example: '75487129' })
  @IsOptional()
  @IsString()
  @Matches(/^[67]\d{7}$/, {
    message: 'contact_phone must be 8 digits starting with 6 or 7',
  })
  contact_phone?: string;

  @ApiPropertyOptional({ example: 4, minimum: 1, maximum: 20 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  purchase_attempts?: number;

  @ApiPropertyOptional({ example: 15, minimum: 1, maximum: 1440 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1440)
  purchase_lock_minutes?: number;

  @ApiPropertyOptional({ example: 90, minimum: 1, maximum: 3650 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(3650)
  wallet_validity_days?: number;
}
