// Nest framework
import { Get, Controller } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

// Tipos (interfaces + enums)
import { ValidPermissions, ValidResourses } from 'src/common/enums';

// Entidades
import { Office } from '../../offices/entities/office.entity';

// Servicios / helpers
import { Auth, GetCompany, GetOffice, Resource } from 'src/auth/decorators';
import { RoutesForCashierService } from './routes-for-cashiers.service';

//!
@Resource(ValidResourses.ROUTES_CASHIER)
@ApiBearerAuth('access-token')
//!

@ApiTags('Routes: For Cashier')
@Controller('routes/for-cashier')
export class RoutesForCashierController {
  constructor(
    private readonly routesForCashierService: RoutesForCashierService,
  ) {}

  //? ============================================================================================== */
  //?                                        FindAll                                                 */
  //? ============================================================================================== */

  //!
  @Auth(ValidPermissions.READ)
  //!
  @Get('all')
  finAll(@GetOffice() office: Office) {
    return this.routesForCashierService.findAll(office);
  }

  //? ============================================================================================== */
  //?                                FindAllForOwner                                                 */
  //? ============================================================================================== */

  //!
  @Auth(ValidPermissions.READ)
  //!
  @Get('owner/all')
  finAllForOwner(@GetCompany() companyId: number) {
    return this.routesForCashierService.findAllForOwner(companyId);
  }
}
