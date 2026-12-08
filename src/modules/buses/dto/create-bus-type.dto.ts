import { ApiProperty } from '@nestjs/swagger';
import {
  IsArray,
  ArrayMaxSize,
  ArrayMinSize,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

import { SeatType } from '../enums';

import { DeckLayoutDto } from './deck-layout.dto';

export class CreateBusTypeDto {
  @ApiProperty({
    description: 'List of decks (floors) for the bus type',
    type: [DeckLayoutDto],
    example: [
      {
        deck: 1,
        price: '50.00',
        deckType: 'LEITO',
        seats: [
          {
            row: 1,
            column: 1,
            seatNumber: '1A',
            type: SeatType.SEAT,
          },
          {
            row: 1,
            column: 2,
            seatNumber: '1B',
            type: SeatType.SEAT,
          },
        ],
      },
      {
        deck: 2,
        price: '50.00',
        deckType: 'SEMICAMA',
        seats: [
          {
            row: 1,
            column: 1,
            seatNumber: '2A',
            type: SeatType.SEAT,
          },
          {
            row: 1,
            column: 2,
            seatNumber: '2B',
            type: SeatType.SEAT,
          },
        ],
      },
    ],
  })
  //! uno o dos pisos (DeckLayoutDto.deck es 1 o 2)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(2)
  @ValidateNested({ each: true })
  @Type(() => DeckLayoutDto)
  decks: DeckLayoutDto[];
}
