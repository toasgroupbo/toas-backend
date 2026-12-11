// Librerías externas
import { ApiProperty } from '@nestjs/swagger';
import {
  Matches,
  IsArray,
  IsNumber,
  IsString,
  IsNotEmpty,
  IsDateString,
  ArrayUnique,
  ArrayNotEmpty,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

//? ============================================================================================== */
//?                                     Passenger                                                  */
//? ============================================================================================== */

export class PassengerDto {
  @ApiProperty({ example: 'Juan Perez' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiProperty({ example: '1234567' })
  @IsString()
  @IsNotEmpty()
  ci: string;

  //! obligatoria en app y oficina. Que no sea futura se valida en el service (con la fecha de Bolivia)
  @ApiProperty({ example: '1990-05-21', description: 'Formato YYYY-MM-DD' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'birthDate must be a date in YYYY-MM-DD format',
  })
  @IsDateString({ strict: true })
  birthDate: string;
}

//? ============================================================================================== */
//?                                Passenger_Seat                                                  */
//? ============================================================================================== */

export class PassengerSeatBatchDto {
  @ApiProperty({ example: 10 })
  @IsNumber()
  seatId: number;

  @ApiProperty({ type: PassengerDto })
  @ValidateNested()
  @Type(() => PassengerDto)
  passenger: PassengerDto;
}

//? ============================================================================================== */
//?                          Passenger_Seat_InApp                                                  */
//? ============================================================================================== */

export class AssignPassengersBatchInAppDto {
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
