// Librerías externas
import { ApiProperty } from '@nestjs/swagger';
import {
  Min,
  IsArray,
  IsNumber,
  ArrayUnique,
  ArrayMinSize,
} from 'class-validator';
import { Type } from 'class-transformer';

export class GenerateWalletForRechargeDto {
  @ApiProperty({
    description: 'Customer IDs array',
    example: [1, 2, 3],
    type: [Number],
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsNumber({}, { each: true })
  @Type(() => Number)
  customerIds: number[];

  @ApiProperty({
    description: 'Monto Por Customer',
    example: 50,
  })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  amountPerCustomer: number;
}
