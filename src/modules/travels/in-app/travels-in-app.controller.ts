import {
  Get,
  Param,
  Query,
  UseGuards,
  Controller,
  ParseIntPipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiQuery, ApiTags } from '@nestjs/swagger';

import { Auth, Resource } from '../../../auth/decorators';
import { ValidResourses } from 'src/common/enums';
import { CustomerOrGuestGuard } from '../../tickets/guards/customer-or-guest.guard';

import { TravelInAppFilterDto, TravelInAppSearchDto } from '../pagination';

import { TravelsInAppService } from './travels-in-app.service';

//!
@Resource(ValidResourses.TRAVEL_APP)
@ApiBearerAuth('access-token')
//!

@ApiTags('Travels: In App')
@Controller('travels/in-app')
export class TravelsInAppController {
  constructor(private readonly travelsInAppService: TravelsInAppService) {}

  //? ============================================================================================== */
  //?                                       FindAll                                                  */
  //? ============================================================================================== */

  //!
  @UseGuards(CustomerOrGuestGuard) //! invitados permitidos (solo lectura)
  @Auth()
  //!
  @ApiQuery({
    name: 'departure_time',
    required: false,
    type: Date,
  })
  @ApiQuery({
    name: 'origin_placeId',
    required: true,
    type: Number,
  })
  @ApiQuery({
    name: 'destination_placeId',
    required: true,
    type: Number,
  })
  @Get('all')
  finAll(@Query() filters: TravelInAppFilterDto) {
    return this.travelsInAppService.findAll(filters);
  }

  //? ============================================================================================== */
  //?                                SearchNextWeek                                                  */
  //? ============================================================================================== */

  //!
  @UseGuards(CustomerOrGuestGuard) //! invitados permitidos (solo lectura)
  @Auth()
  //!
  @ApiQuery({
    name: 'departure_time',
    required: false,
    type: Date,
  })
  @ApiQuery({
    name: 'origin_placeId',
    required: true,
    type: Number,
  })
  @ApiQuery({
    name: 'destination_placeId',
    required: true,
    type: Number,
  })
  @Get('search-next-week')
  searchNextWeek(@Query() filters: TravelInAppFilterDto) {
    return this.travelsInAppService.findNextWeek(filters);
  }

  //? ============================================================================================== */
  //?                                        Search                                                  */
  //? ============================================================================================== */

  //! la ruta tiene que ir antes de ':id' (si no, "search" lo toma ParseIntPipe y responde 400)
  //!
  @UseGuards(CustomerOrGuestGuard) //! invitados permitidos (solo lectura)
  @Auth()
  //!
  @ApiQuery({
    name: 'departure_time',
    required: false,
    type: Date,
    description:
      'Día que se busca (YYYY-MM-DD). Sin él: hoy. Solo ese día, sin los viajes que ya salieron',
  })
  @ApiQuery({
    name: 'origin_placeId',
    required: true,
    type: Number,
  })
  @ApiQuery({
    name: 'destination_placeId',
    required: true,
    type: Number,
  })
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 10 })
  @Get('search')
  search(@Query() filters: TravelInAppSearchDto) {
    return this.travelsInAppService.search(filters);
  }

  //? ============================================================================================== */
  //?                                       FindOne                                                  */
  //? ============================================================================================== */

  //!
  @UseGuards(CustomerOrGuestGuard) //! invitados permitidos (solo lectura)
  @Auth()
  //!
  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.travelsInAppService.findOne(id);
  }
}
