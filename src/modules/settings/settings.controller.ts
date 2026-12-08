// Nest framework
import { Controller, Get, Post, Body, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

// Tipos (interfaces + enums)
import { ValidPermissions, ValidResourses } from 'src/common/enums';

// DTOs
import { UpdateSettingDto } from './dto';

// Servicios / helpers
import { Auth, Resource } from 'src/auth/decorators';
import { SettingsService } from './settings.service';

//!
@Resource(ValidResourses.SETTING)
//!

@ApiTags('Settings')
@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  //? ============================================================================================== */
  //?                                        Create                                                  */
  //? ============================================================================================== */

  /*   @Post()
  create(@Body() dto: CreateSettingDto) {
    return this.settingsService.create(dto);
  } */

  //? ============================================================================================== */
  //?                                       FindOne                                                  */
  //? ============================================================================================== */

  //! público a propósito (sin @Auth): la app muestra los términos y las políticas antes del login
  @Get()
  findOne() {
    return this.settingsService.findOne();
  }

  //? ============================================================================================== */
  //?                                        Update                                                  */
  //? ============================================================================================== */

  //! antes era público: cualquiera podía cambiar los términos y las políticas sin loguearse
  //!
  @Auth(ValidPermissions.UPDATE)
  @ApiBearerAuth('access-token')
  //!
  @Patch()
  update(@Body() dto: UpdateSettingDto) {
    return this.settingsService.update(dto);
  }
}
