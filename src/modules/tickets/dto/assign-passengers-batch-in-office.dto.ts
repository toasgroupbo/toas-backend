// Librerías externas
import { ApiProperty } from '@nestjs/swagger';
import {
  IsArray,
  IsNumber,
  ArrayUnique,
  ArrayNotEmpty,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

// DTOs
import { PassengerSeatBatchDto } from './assign-passengers-batch-in-app.dto';

//? ============================================================================================== */
//?                       Passenger_Seat_InOffice                                                  */
//? ============================================================================================== */

export class AssignPassengersBatchInOfficeDto {
  @ApiProperty({ example: 1 })
  @IsNumber()
  ticketId: number;

  @ApiProperty({ type: [PassengerSeatBatchDto] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique((p: PassengerSeatBatchDto) => p.seatId)
  @ValidateNested({ each: true })
  @Type(() => PassengerSeatBatchDto)
  passengers: PassengerSeatBatchDto[];
}
