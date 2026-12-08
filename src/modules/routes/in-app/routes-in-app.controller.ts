// Nest framework
import { Get, Controller, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

// Tipos (interfaces + enums)
import { ValidResourses } from 'src/common/enums';

// Servicios / helpers
import { Auth, Resource } from 'src/auth/decorators';
import { CustomerOrGuestGuard } from '../../tickets/guards/customer-or-guest.guard';
import { RoutesInAppService } from './routes-in-app.service';

//!
@Resource(ValidResourses.ROUTE_APP)
@ApiBearerAuth('access-token')
//!

@ApiTags('Routes: In App')
@Controller('routes/in-app')
export class RoutesInAppController {
  constructor(private readonly routesInAppService: RoutesInAppService) {}

  //? ============================================================================================== */
  //?                                        FindAll                                                 */
  //? ============================================================================================== */

  //!
  @UseGuards(CustomerOrGuestGuard) //! invitados permitidos (solo lectura)
  @Auth()
  //!
  @Get('all')
  finAll() {
    return this.routesInAppService.findAll();
  }
}
