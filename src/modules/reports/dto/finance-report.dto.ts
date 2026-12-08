// Nest framework
import { ApiPropertyOptional } from '@nestjs/swagger';

// Librerías externas
import { IsDateString, IsOptional } from 'class-validator';

//! fechas 'YYYY-MM-DD' (hora de Bolivia) sobre la fecha de salida del viaje. Sin fechas: todo
export class FinanceReportDto {
  @ApiPropertyOptional({ example: '2026-11-01' })
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @ApiPropertyOptional({ example: '2026-11-30' })
  @IsOptional()
  @IsDateString()
  endDate?: string;
}
