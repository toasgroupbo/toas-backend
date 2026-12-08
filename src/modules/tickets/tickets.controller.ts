// Nest framework
import { Get, Param, Query, Controller, ParseIntPipe } from '@nestjs/common';
import { ApiBearerAuth, ApiQuery, ApiTags } from '@nestjs/swagger';

// Tipos (interfaces + enums)
import { TicketStatus } from './enums';
import { ValidPermissions, ValidResourses } from 'src/common/enums';

// DTOs
import { TicketForCashierFilterDto } from './pagination/ticket-for-cashier-pagination.dto';

// Servicios / helpers
import { Auth, GetCompany, Resource } from '../../auth/decorators';
import { TicketsService } from './tickets.service';

//!
@Resource(ValidResourses.TICKET)
//!
@ApiTags('Tickets')
@Controller('tickets')
export class TicketsController {
  constructor(private readonly ticketsService: TicketsService) {}

  //? ============================================================================================== */
  //?                                        FindAll                                                 */
  //? ============================================================================================== */

  //!
  @Auth(ValidPermissions.READ)
  @ApiBearerAuth('access-token')
  //!
  @ApiQuery({
    name: 'status',
    required: false,
    enum: [TicketStatus.SOLD, TicketStatus.CANCELLED],
  })
  @ApiQuery({ name: 'companyId', required: false, type: Number }) //! GetCompany
  @Get(':travelId')
  findAll(
    @Query() filters: TicketForCashierFilterDto,
    @Param('travelId', ParseIntPipe) travelId: number,
    @GetCompany() companyId: number,
  ) {
    return this.ticketsService.findAll(companyId, travelId, filters);
  }

  //? ============================================================================================== */
  //?                                        FindOne                                                 */
  //? ============================================================================================== */

  //!
  @Auth(ValidPermissions.READ)
  @ApiBearerAuth('access-token')
  //!
  @ApiQuery({ name: 'companyId', required: false, type: Number }) //! GetCompany
  @Get('ticket/:id')
  findOne(
    @Param('id', ParseIntPipe) ticketId: number,
    @GetCompany() companyId: number,
  ) {
    return this.ticketsService.findOne(companyId, ticketId);
  }
}
