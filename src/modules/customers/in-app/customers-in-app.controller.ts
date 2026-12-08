// Nest framework
import {
  Get,
  Body,
  Patch,
  Delete,
  UseGuards,
  Controller,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

// Tipos (interfaces + enums)
import { ValidResourses } from 'src/common/enums';

// DTOs
import { UpdateCustomerDto } from '../dto';

// Entidades
import { Customer } from '../entities/customer.entity';

// Servicios / helpers
import { Auth, GetCustomer, Resource } from 'src/auth/decorators';
import { IsVerifyGuard } from '../../tickets/guards/is-verify.guard';
import { WalletService } from 'src/modules/wallet/wallet.service';
import { SettingsService } from 'src/modules/settings/settings.service';
import { CustomersService } from '../customers.service';
import { CustomersInAppService } from './customers-in-app.service';

//!
@Resource(ValidResourses.CUSTOMER_APP)
@ApiBearerAuth('access-token')
//!

@ApiTags('Customers: In App')
@Controller('customers/in-app')
export class CustomersInAppController {
  constructor(
    private readonly customerInAppService: CustomersInAppService,
    private readonly walletService: WalletService,
    private readonly customersService: CustomersService,
    private readonly settingsService: SettingsService,
  ) {}

  //? ============================================================================================== */
  //?                                    Get_Me                                                      */
  //? ============================================================================================== */

  //!
  @UseGuards(IsVerifyGuard)
  @Auth()
  //!
  @Get('me')
  me(@GetCustomer() customer: Customer) {
    return this.customerInAppService.me(customer);
  }

  //? ============================================================================================== */
  //?                                        Update                                                  */
  //? ============================================================================================== */

  //!
  @UseGuards(IsVerifyGuard)
  @Auth()
  //!
  @Patch()
  update(@Body() dto: UpdateCustomerDto, @GetCustomer() customer: Customer) {
    return this.customerInAppService.update(customer, dto);
  }

  //? ============================================================================================== */
  //?                                    Delete_Me                                                   */
  //? ============================================================================================== */

  //! el cliente elimina su propia cuenta (requisito de App Store). Misma lógica que el borrado del admin
  //!
  @UseGuards(IsVerifyGuard)
  @Auth()
  //!
  @Delete('me')
  deleteMe(@GetCustomer() customer: Customer) {
    return this.customersService.remove(customer.id);
  }

  //? ============================================================================================== */
  //?                                 Get_Penalities                                                 */
  //? ============================================================================================== */

  //!
  @UseGuards(IsVerifyGuard)
  @Auth()
  //!
  @Get('penalities')
  getPenalities(@GetCustomer() customer: Customer) {
    return this.customerInAppService.getPenalities(customer);
  }

  //? ============================================================================================== */
  //?                               Delete_Penalities                                                */
  //? ============================================================================================== */

  //! solo para pruebas: el cliente se borraba su propia penalización y el bloqueo no servía.
  //! La penalización se reinicia sola cuando paga un ticket (tickets.service resetPenalty)
  /* @UseGuards(IsVerifyGuard)
  @Auth()
  @Delete('penalities')
  deletePenalities(@GetCustomer() customer: Customer) {
    return this.customerInAppService.deletePenalities(customer);
  } */

  //? ============================================================================================== */
  //?                             FindAll_Passengers                                                 */
  //? ============================================================================================== */

  //!
  @UseGuards(IsVerifyGuard)
  @Auth()
  //!
  @Get('passengers')
  findAllPassengers(@GetCustomer() customer: Customer) {
    return this.customerInAppService.findAllPassengers(customer);
  }

  //? ============================================================================================== */
  //?                                   Get_Balance                                                  */
  //? ============================================================================================== */

  //!
  @UseGuards(IsVerifyGuard)
  @Auth()
  //!
  @Get('balance')
  getBalance(@GetCustomer() customer: Customer) {
    return this.walletService.getAvailableBalance({ customer: customer });
  }

  //? ============================================================================================== */
  //?                           Get_Balance_History                                                  */
  //? ============================================================================================== */

  //!
  @UseGuards(IsVerifyGuard)
  @Auth()
  //!
  @Get('balance/history')
  getBalanceHistory(@GetCustomer() customer: Customer) {
    return this.walletService.getBalanceHistory(customer);
  }

  //? ============================================================================================== */
  //?                           Get_Balance_Config                                                    */
  //? ============================================================================================== */

  //!
  @UseGuards(IsVerifyGuard)
  @Auth()
  //!
  //! misma respuesta de siempre; el valor ahora sale de Settings (antes BALANCE_EXPIRATION_DAYS)
  @Get('balance/config')
  async getBalanceConfig() {
    const { walletValidityDays } = await this.settingsService.getAppParams();
    return { expirationDays: walletValidityDays };
  }
}
