// Nest framework
import { ApiPropertyOptional } from '@nestjs/swagger';

// Librerías externas
import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsOptional, Min } from 'class-validator';

// Tipos (interfaces + enums)
import { TravelStatus } from 'src/modules/travels/enums';

// DTOs
import { PaginationDto } from 'src/common/pagination/pagination.dto';

//! estado de la salida: vigentes o cerradas
export const SALES_TRAVEL_STATUSES = [
  TravelStatus.ACTIVE,
  TravelStatus.CLOSED,
] as const;
export type SalesTravelStatus = (typeof SALES_TRAVEL_STATUSES)[number];

//! GET /reports/sales/by-cashier. Las fechas son de la VENTA del ticket (hora de Bolivia)
export class SalesByCashierPaginationDto extends PaginationDto {
  //! lo lee @GetCompany() (super admin actuando como empresa); acá solo para que la query lo acepte
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  companyId?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  cashierId?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  origin_placeId?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  destination_placeId?: number;

  @ApiPropertyOptional({ example: '2026-11-01' })
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @ApiPropertyOptional({ example: '2026-11-30' })
  @IsOptional()
  @IsDateString()
  endDate?: string;

  @ApiPropertyOptional({ enum: SALES_TRAVEL_STATUSES })
  @IsOptional()
  @IsIn(SALES_TRAVEL_STATUSES)
  status?: SalesTravelStatus;
}
