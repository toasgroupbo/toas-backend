// Librerías externas
import { ApiProperty } from '@nestjs/swagger';
import {
  IsEnum,
  IsArray,
  IsString,
  IsDefined,
  ArrayUnique,
  ArrayNotEmpty,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

// Tipos (interfaces + enums)
import { PaymentType } from '../enums/payment-type.enum';

// DTOs
import { BillingDto } from './billing.dto';
import { CreateTicketDto } from './create-ticket.dto';
import { SeatSelectionInOfficeDto } from './selected-seats.dto';

export class CreateTicketInOfficeDto extends CreateTicketDto {
  //! sin ArrayNotEmpty, una lista vacía terminaba en un `IN ()` inválido (500)
  @ApiProperty({
    type: [SeatSelectionInOfficeDto],
    example: [{ seatId: '1', price: '40.00' }, { seatId: '2' }],
  })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique((s: SeatSelectionInOfficeDto) => s.seatId)
  @ValidateNested({ each: true })
  @Type(() => SeatSelectionInOfficeDto)
  seatSelections: SeatSelectionInOfficeDto[];

  @ApiProperty({
    type: BillingDto,
    description: 'Datos de facturación',
  })
  @ValidateNested()
  @Type(() => BillingDto)
  @IsDefined()
  billing: BillingDto;

  @ApiProperty({
    example: PaymentType.CASH,
    enum: [PaymentType.QR, PaymentType.CASH],
  })
  @IsString()
  @IsEnum([PaymentType.QR, PaymentType.CASH])
  payment_type: PaymentType;
}
