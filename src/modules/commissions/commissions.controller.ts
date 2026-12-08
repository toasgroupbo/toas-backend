// Nest framework
import { Get, Post, Query, Controller } from '@nestjs/common';
import { ApiBearerAuth, ApiQuery, ApiTags } from '@nestjs/swagger';

// Tipos (interfaces + enums)
import { ValidPermissions, ValidResourses } from 'src/common/enums';

// DTOs
import {
  CommissionPaginationDto,
  COMMISSION_TRAVEL_STATUSES,
  CommissionAdminPaginationDto,
  CommissionByCompanyPaginationDto,
} from './pagination/commission.pagination';

// Servicios / helpers
import { Auth, GetCompany, Resource } from 'src/auth/decorators';
import { CommissionsService } from './commissions.service';

//!
@Resource(ValidResourses.COMMISSION)
@ApiBearerAuth('access-token')
//!
@ApiTags('Commissions')
@Controller('commissions')
export class CommissionsController {
  constructor(private readonly commissionsService: CommissionsService) {}

  //? ============================================================================================== */
  //?                                        Create                                                  */
  //? ============================================================================================== */

  //! responde { created, skipped } (antes 201 sin body)
  //!
  @Auth(ValidPermissions.CREATE_ADMIN)
  //!
  @Post()
  create() {
    return this.commissionsService.create();
  }

  //? ============================================================================================== */
  //?                                       FindAll                                                  */
  //? ============================================================================================== */

  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'search', required: false, type: String })
  @ApiQuery({ name: 'startDate', required: false, type: String })
  @ApiQuery({ name: 'endDate', required: false, type: String })
  @ApiQuery({ name: 'companyId', required: false, type: Number })
  @ApiQuery({ name: 'companyEnabled', required: false, type: Boolean })

  //!
  @Auth(ValidPermissions.READ_ADMIN)
  //!
  @Get()
  findAll(@Query() filters: CommissionAdminPaginationDto) {
    return this.commissionsService.findAll(filters);
  }

  //? ============================================================================================== */

  //! reporte por empresa del super admin (una fila por empresa, con totales y generatedAt)
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'search', required: false, type: String })
  @ApiQuery({ name: 'startDate', required: false, type: String })
  @ApiQuery({ name: 'endDate', required: false, type: String })
  @ApiQuery({ name: 'companyId', required: false, type: Number })
  @ApiQuery({ name: 'companyEnabled', required: false, type: Boolean })
  @ApiQuery({
    name: 'travelStatus',
    required: false,
    enum: COMMISSION_TRAVEL_STATUSES,
  })

  //!
  @Auth(ValidPermissions.READ_ADMIN)
  //!
  @Get('by-company')
  findAllByCompany(@Query() filters: CommissionByCompanyPaginationDto) {
    return this.commissionsService.findAllByCompany(filters);
  }

  //? ============================================================================================== */

  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'startDate', required: false, type: String })
  @ApiQuery({ name: 'endDate', required: false, type: String })

  //!
  @Auth(ValidPermissions.READ_COMPANY)
  //!
  @ApiQuery({ name: 'companyId', required: false, type: Number }) //! GetCompany
  @Get('company')
  findAllForCompany(
    @GetCompany() companyId: number,
    @Query() filters: CommissionPaginationDto,
  ) {
    return this.commissionsService.findAllForCompany(companyId, filters);
  }
}
