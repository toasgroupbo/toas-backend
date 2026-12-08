import { IsDateString, IsOptional } from 'class-validator';

//! fechas 'YYYY-MM-DD' (llegan como texto en la query; antes estaban tipadas como Date)
export class ReportPaginationDto {
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;
}
