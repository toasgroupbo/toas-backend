// Librerías externas
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  Matches,
  IsString,
  IsOptional,
  IsNotEmpty,
  IsNumberString,
} from 'class-validator';

// Tipos (interfaces + enums)
import type { SeatPassenger } from '../interfaces/ticket-snapshots.interface';

//! para guaradar en la entity
export class SelectedSeatsDto {
  id?: number; //! id del travel_seat

  @IsString()
  seatNumber: string;

  @IsNumberString()
  price: string;

  //! copia del pasajero: el travel_seat lo borra al cancelar/vencer el ticket
  passenger?: SeatPassenger | null;
}

//! para la creacion del ticket para el cajero
export class SeatSelectionInOfficeDto {
  @ApiProperty({ example: '1' })
  @IsString()
  @IsNotEmpty()
  seatId: string;

  //! @IsNumberString acepta "-40": el Matches deja solo montos >= 0 con hasta 2 decimales
  @ApiPropertyOptional({ example: '45.50', required: false })
  @IsOptional()
  @IsNumberString()
  @Matches(/^\d+(\.\d{1,2})?$/, {
    message: 'price must be a non-negative amount with up to 2 decimals',
  })
  price?: string;
}

//! para la creacion del ticket para la app
export class SeatSelectionInAppDto {
  @ApiProperty({ example: '1' })
  @IsString()
  @IsNotEmpty()
  seatId: string;
}
