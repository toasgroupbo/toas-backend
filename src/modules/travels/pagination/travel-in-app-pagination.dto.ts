import { Type } from 'class-transformer';
import {
  Max,
  Min,
  IsInt,
  IsNumber,
  IsOptional,
  IsDateString,
} from 'class-validator';

//! la app carga de a 10 a medida que se avanza; tope para que no pida la tabla entera
const MAX_SEARCH_LIMIT = 50;

export class TravelInAppFilterDto {
  @Type(() => Number)
  @IsNumber()
  origin_placeId: number;

  @Type(() => Number)
  @IsNumber()
  destination_placeId: number;

  @IsOptional()
  @IsDateString()
  departure_time?: string;
}

//! GET /travels/in-app/search: misma ruta desde departure_time (o desde ahora) en adelante, paginado
export class TravelInAppSearchDto extends TravelInAppFilterDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_SEARCH_LIMIT)
  @Type(() => Number)
  limit?: number = 10;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  page?: number = 1;
}
