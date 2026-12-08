// Librerías externas
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

//! máximo de filas por página: corta los ?limit=1000000 que traían toda la tabla
export const MAX_PAGE_LIMIT = 500;

//! enteros y >= 1: antes ?page=0 dejaba el OFFSET negativo y ?limit=2.5 un LIMIT decimal (500 de Postgres)
export class PaginationDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_LIMIT)
  @Type(() => Number)
  limit?: number = 10;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  page?: number = 1;

  @IsOptional()
  @IsString()
  search?: string;
}
