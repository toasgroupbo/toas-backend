import {
  IsIn,
  IsNumber,
  IsBoolean,
  IsOptional,
  IsDateString,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';

import { PaginationDto } from 'src/common/pagination/pagination.dto';

import { TravelStatus } from 'src/modules/travels/enums';

//! "true"/"false" de la query a boolean
const toBoolean = ({ value }: { value: unknown }) => {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
};

//! estados de salida que filtran los reportes de comisiones por empresa: vigentes o cerradas
export const COMMISSION_TRAVEL_STATUSES = [
  TravelStatus.ACTIVE,
  TravelStatus.CLOSED,
] as const;
export type CommissionTravelStatus =
  (typeof COMMISSION_TRAVEL_STATUSES)[number];

export class CommissionPaginationDto extends PaginationDto {
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  companyId?: number;
}

//! filtros del reporte por salidas del super admin (GET /commissions). Clase aparte para que
//! /commissions/company no acepte companyEnabled y lo ignore
export class CommissionAdminPaginationDto extends CommissionPaginationDto {
  @IsOptional()
  @IsBoolean()
  @Transform(toBoolean)
  companyEnabled?: boolean;
}

//! reporte por empresa (GET /commissions/by-company): suma "vigentes" (viajes activos, calculado
//! en vivo) y/o "cerradas" (comisiones generadas). search busca por nombre de empresa
export class CommissionByCompanyPaginationDto extends CommissionAdminPaginationDto {
  @IsOptional()
  @IsIn(COMMISSION_TRAVEL_STATUSES)
  travelStatus?: CommissionTravelStatus;
}
