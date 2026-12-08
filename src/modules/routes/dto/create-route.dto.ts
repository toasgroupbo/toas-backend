// Nest framework
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

// Librerías externas
import {
  Min,
  IsInt,
  IsArray,
  IsString,
  IsOptional,
  IsPositive,
} from 'class-validator';

export class CreateRouteDto {
  @ApiPropertyOptional({
    example: ['Point A', 'Point B', 'Point C'],
  })
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  pass_by: string[];

  @ApiProperty({
    example: 5,
  })
  @IsInt()
  @Min(1)
  travel_hours: number;

  //* ============================================================================================== */
  //*                                        Relations                                               */
  //* ============================================================================================== */

  @ApiProperty({
    description: 'Office ID (de la empresa)',
    example: 1,
  })
  @IsInt()
  @IsPositive()
  officeOriginId: number;

  @ApiProperty({
    description: 'Office ID (de la empresa)',
    example: 2,
  })
  @IsInt()
  @IsPositive()
  officeDestinationId: number;
}
