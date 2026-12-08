// Nest framework
import {
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Controller,
  ParseIntPipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

// Tipos (interfaces + enums)
import { ValidResourses, ValidPermissions } from '../../common/enums';

// DTOs
import { CreateRoleDto, UpdateRoleDto } from './dto';

// Servicios / helpers
import { Auth, Resource } from '../../auth/decorators';
import { RolesService } from './roles.service';

//!
@Resource(ValidResourses.ROL)
@ApiBearerAuth('access-token')
//!

@ApiTags('Roles')
@Controller('roles')
export class RolesController {
  constructor(private readonly rolesService: RolesService) {}

  //? ============================================================================================== */
  //?                                        Create                                                  */
  //? ============================================================================================== */

  //!
  @Auth(ValidPermissions.CREATE)
  //!
  @Post()
  create(@Body() createRoleDto: CreateRoleDto) {
    return this.rolesService.create(createRoleDto);
  }

  //? ============================================================================================== */
  //?                                        FindAll                                                 */
  //? ============================================================================================== */

  //!
  @Auth(ValidPermissions.READ)
  //!
  @Get()
  findAll() {
    return this.rolesService.findAll();
  }

  //? ============================================================================================== */
  //?                               FindAll_Cashiers                                                 */
  //? ============================================================================================== */

  //!
  @Auth(ValidPermissions.READ_CASHIERS)
  //!
  @Get('cashiers/all')
  findAllCashiers() {
    return this.rolesService.findAllCashiers();
  }

  //? ============================================================================================== */
  //?                                        FindOne                                                 */
  //? ============================================================================================== */

  //! ParseIntPipe: antes un id que no era número daba 500 (NaN en la query)
  //!
  @Auth(ValidPermissions.READ)
  //!
  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.rolesService.findOne(id);
  }

  //? ============================================================================================== */
  //?                                        Update                                                  */
  //? ============================================================================================== */

  //!
  @Auth(ValidPermissions.UPDATE)
  //!
  @Patch(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateRoleDto: UpdateRoleDto,
  ) {
    return this.rolesService.update(id, updateRoleDto);
  }

  //? ============================================================================================== */
  //?                                        Delete                                                  */
  //? ============================================================================================== */

  //!
  @Auth(ValidPermissions.DELETE)
  //!
  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.rolesService.remove(id);
  }
}
