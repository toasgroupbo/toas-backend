// Nest framework
import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiQuery, ApiTags } from '@nestjs/swagger';

// Tipos (interfaces + enums)
import { ValidPermissions, ValidResourses } from 'src/common/enums';

// DTOs
import {
  DashboardTravelsFilter,
  GetDashboardTravelsDto,
} from './dto/get-dashboard-travels.dto';

// Servicios / helpers
import { Auth, GetCompany, Resource } from 'src/auth/decorators';
import { DashboardsService } from './dashboards.service';

//!
@Resource(ValidResourses.DASHBOARD)
@ApiBearerAuth('access-token')
//!

@ApiTags('Dashboards')
@Controller('dashboards')
export class DashboardsController {
  constructor(private readonly dashboardsService: DashboardsService) {}

  //? ============================================================================================== */
  //?                              Dashboard: Admin                                                  */
  //? ============================================================================================== */

  //!
  @Auth(ValidPermissions.READ_ADMIN)
  //!
  @ApiQuery({ name: 'status', required: false, enum: DashboardTravelsFilter })
  @Get('admin')
  getGeneralDashboard(@Query() { status }: GetDashboardTravelsDto) {
    return this.dashboardsService.getGeneralDashboard(status);
  }

  //? ============================================================================================== */
  //?                            Dashboard: Company                                                  */
  //? ============================================================================================== */

  //!
  @Auth(ValidPermissions.READ_COMPANY)
  //!
  @ApiQuery({ name: 'companyId', required: false, type: Number })
  @ApiQuery({ name: 'status', required: false, enum: DashboardTravelsFilter })
  @Get('company')
  getCompanyDashboard(
    @GetCompany() companyId: number,
    @Query() { status }: GetDashboardTravelsDto,
  ) {
    return this.dashboardsService.getCompanyDashboard(companyId, status);
  }
}
