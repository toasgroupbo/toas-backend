// Librerías externas
import { ApiProperty } from '@nestjs/swagger';
import {
  IsArray,
  ArrayUnique,
  ArrayNotEmpty,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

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
}
