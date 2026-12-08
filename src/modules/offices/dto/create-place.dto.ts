import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class CreatePlaceDto {
  @ApiProperty({ example: 'name of place' })
  @IsString()
  @IsNotEmpty()
  name: string;
}
