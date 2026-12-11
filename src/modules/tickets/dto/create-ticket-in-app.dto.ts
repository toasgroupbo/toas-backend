// Librerías externas
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsString,
  IsOptional,
  IsNotEmpty,
  ArrayUnique,
  ArrayNotEmpty,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';

// DTOs
import { CreateTicketDto } from './create-ticket.dto';
import { SeatSelectionInAppDto } from './selected-seats.dto';

export class CreateTicketInAppDto extends CreateTicketDto {
  //! sin ArrayNotEmpty, una lista vacía terminaba en un `IN ()` inválido (500)
  @ApiProperty({
    type: [SeatSelectionInAppDto],
    example: [{ seatId: '1' }, { seatId: '2' }],
  })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique((s: SeatSelectionInAppDto) => s.seatId)
  @ValidateNested({ each: true })
  @Type(() => SeatSelectionInAppDto)
  seatSelections: SeatSelectionInAppDto[];

  //! obligatorio solo si el cliente no tiene teléfono en su perfil (si falta: 400 PHONE_REQUIRED).
  //! Si viene, se guarda en el perfil para las próximas compras. Acepta número, como PATCH /customers/in-app
  @ApiPropertyOptional({ example: '78926281' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'number'
      ? String(value)
      : typeof value === 'string'
        ? value.trim()
        : value,
  )
  @IsString()
  @IsNotEmpty()
  contactPhone?: string;
}
