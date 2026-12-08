// Nest framework
import { ApiPropertyOptional } from '@nestjs/swagger';

// Librerías externas
import { IsDateString, IsOptional } from 'class-validator';

// DTOs
import { TravelPaginationDto } from 'src/modules/travels/pagination';

//! filtros propios de "Ver Viajes" del reporte de depósitos. DTO aparte para que los otros
//! listados que usan TravelPaginationDto no acepten (e ignoren) estos campos
export class TransactionTravelsPaginationDto extends TravelPaginationDto {
  @ApiPropertyOptional({
    description: 'Deposit date (travel.paidAt) from this day, Bolivia time',
    example: '2026-11-01',
  })
  @IsOptional()
  @IsDateString()
  depositStartDate?: string;

  @ApiPropertyOptional({
    description: 'Deposit date (travel.paidAt) up to this day (inclusive)',
    example: '2026-11-30',
  })
  @IsOptional()
  @IsDateString()
  depositEndDate?: string;
}
