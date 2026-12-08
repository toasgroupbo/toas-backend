// Nest framework
import {
  Get,
  Body,
  Patch,
  Param,
  Delete,
  Controller,
  ParseIntPipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

// Tipos (interfaces + enums)
import { ValidPermissions, ValidResourses } from 'src/common/enums';

// DTOs
import { UpdateBankAccountDto } from './dto';

// Servicios / helpers
import { Auth, Resource } from 'src/auth/decorators';
import { BankAccountsService } from './bank-accounts.service';

//! TODOS los endpoints están comentados: las cuentas se ven y se editan junto a la empresa
//! (PATCH /companies/:id) y al dueño (PATCH /owners/:id, con 2FA + contraseña). El PATCH de acá
//! cambiaba cualquier cuenta (incluida la del dueño, a donde se le paga) sin 2FA, y los GET
//! listaban todas las cuentas sin decir de quién son

//!
@Resource(ValidResourses.BANK_ACCOUNT)
@ApiBearerAuth('access-token')
//!

@ApiTags('Bank Accounts')
@Controller('bank-accounts')
export class BankAccountsController {
  constructor(private readonly bankAccountsService: BankAccountsService) {}

  //? ============================================================================================== */
  //?                                        Create                                                  */
  //? ============================================================================================== */

  /*//!
  @Auth(ValidPermissions.CREATE)
  //!
  @Post()
  create(@Body() createBankAccountDto: CreateBankAccountDto) {
    return this.bankAccountsService.create(createBankAccountDto);
  }*/

  //? ============================================================================================== */
  //?                                        FindAll                                                 */
  //? ============================================================================================== */

  /* //!
  @Auth(ValidPermissions.READ)
  //!
  @Get()
  findAll() {
    return this.bankAccountsService.findAll();
  } */

  //? ============================================================================================== */
  //?                                        FindOne                                                 */
  //? ============================================================================================== */

  /* //!
  @Auth(ValidPermissions.READ)
  //!
  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.bankAccountsService.findOne(id);
  } */

  //? ============================================================================================== */
  //?                                        Update                                                  */
  //? ============================================================================================== */

  /* //!
  @Auth(ValidPermissions.UPDATE)
  //!
  @Patch(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateBankAccountDto,
  ) {
    return this.bankAccountsService.update(id, dto);
  } */

  //? ============================================================================================== */
  //?                                        Delete                                                  */
  //? ============================================================================================== */

  /* //!
  @Auth(ValidPermissions.DELETE)
  //!
  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.bankAccountsService.remove(id);
  } */
}
