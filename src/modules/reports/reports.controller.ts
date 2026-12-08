// Nest framework
import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiQuery, ApiTags } from '@nestjs/swagger';

// Tipos (interfaces + enums)
import { ValidPermissions, ValidResourses } from 'src/common/enums';

// DTOs
import { FinanceReportDto } from './dto/finance-report.dto';
import { SalesByCashierPaginationDto } from './dto/sales-by-cashier.dto';

// Servicios / helpers
import { Auth, GetCompany, Resource } from 'src/auth/decorators';
import { ReportsService } from './reports.service';

//! reportes del panel. Mismo criterio que COMMISSION y DASHBOARD: READ_ADMIN = vista global del
//! super admin; READ_COMPANY = una empresa (la del usuario, o ?companyId=X para el super admin)
//!
@Resource(ValidResourses.REPORT)
@ApiBearerAuth('access-token')
//!

@ApiTags('Reports')
@Controller('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  //? ============================================================================================== */
  //?                                        Finance                                                 */
  //? ============================================================================================== */

  //! módulo Finanzas del super admin: totales para el arqueo bancario
  //!
  @Auth(ValidPermissions.READ_ADMIN)
  //!
  @Get('finance')
  finance(@Query() filters: FinanceReportDto) {
    return this.reportsService.finance(filters);
  }

  //? ============================================================================================== */
  //?                                  Sales_By_Cashier                                              */
  //? ============================================================================================== */

  //! módulo Ventas del admin de empresa (el super admin manda ?companyId=X)
  //!
  @Auth(ValidPermissions.READ_COMPANY)
  //!
  @ApiQuery({ name: 'companyId', required: false, type: Number }) //! GetCompany
  @Get('sales/by-cashier')
  salesByCashier(
    @GetCompany() companyId: number,
    @Query() filters: SalesByCashierPaginationDto,
  ) {
    return this.reportsService.salesByCashier(companyId, filters);
  }
}
