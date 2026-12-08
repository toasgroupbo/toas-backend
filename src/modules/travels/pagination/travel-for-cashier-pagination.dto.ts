import { Transform, Type } from 'class-transformer';
import {
  IsEnum,
  IsNumber,
  IsBoolean,
  IsOptional,
  IsDateString,
} from 'class-validator';

import { TravelStatus } from '../enums';

import { PaginationDto } from 'src/common/pagination/pagination.dto';

export class TravelForCashierFilterDto extends PaginationDto {
  @Type(() => Number)
  @IsOptional()
  @IsNumber()
  destination_placeId?: number;

  @Type(() => Number)
  @IsOptional()
  @IsNumber()
  origin_placeId?: number;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;

  @IsOptional()
  @IsBoolean()
  @Transform(({ value }: { value: unknown }) => {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value;
  })
  isPaid?: boolean;

  @IsOptional()
  @IsEnum([
    TravelStatus.ACTIVE,
    TravelStatus.CLOSED,
    TravelStatus.CANCELLED,
    TravelStatus.PENDING_APPROVAL,
    TravelStatus.REJECTED,
  ])
  status?: TravelStatus;
}
