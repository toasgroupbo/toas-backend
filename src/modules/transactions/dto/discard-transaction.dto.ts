import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

import { CurrentPasswordDto } from 'src/modules/users/dto/current-password.dto';

export class DiscardTransactionDto extends CurrentPasswordDto {
  @ApiProperty({
    description: 'Why the payment is discarded (saved with the transaction)',
    example: 'Lote rechazado en Cismart: cuenta del owner cerrada',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason: string;
}
