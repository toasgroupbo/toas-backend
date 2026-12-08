import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsDateString, IsObject, IsOptional, IsString } from 'class-validator';

export class UpdateCustomerDto {
  @ApiPropertyOptional({
    example: '123456789',
  })
  @IsOptional()
  @IsString()
  ci?: string;

  @ApiPropertyOptional({
    example: 'juan',
  })
  @IsOptional()
  @IsString()
  name?: string;

  //! la app puede mandarlo como número (78926281): se pasa a texto. Antes no tenía validación
  //! de tipo y un objeto o un array llegaban a la base (500)
  @ApiPropertyOptional({
    example: '78926281',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'number' ? String(value) : value,
  )
  @IsString()
  phone?: string;

  @ApiPropertyOptional({
    example: '1998-04-15',
  })
  @IsOptional()
  @IsDateString()
  birthDate?: string;

  //! datos de facturación que guarda la app (forma libre); el backend no los lee
  @ApiPropertyOptional({})
  @IsOptional()
  @IsObject()
  billingObject?: Record<string, unknown>;
}
