import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsPositive } from 'class-validator';

export class UpdateUserOfficeDto {
  //! sin decoradores de validación, el whitelist rechazaba el campo y el endpoint respondía siempre 400
  @ApiProperty({
    example: 1,
    description: 'Office ID',
  })
  @IsInt()
  @IsPositive()
  NewOfficeId: number;
}
