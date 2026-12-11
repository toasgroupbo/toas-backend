// Nest framework
import {
  Body,
  Get,
  Post,
  Patch,
  Param,
  UseGuards,
  Controller,
  ParseIntPipe,
  StreamableFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

// Librerías externas
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';

// Tipos (interfaces + enums)
import { ValidResourses } from 'src/common/enums';

// DTOs
import {
  AssignBillingDto,
  CreateTicketInAppDto,
  AssignPassengersBatchInAppDto,
} from '../dto';

// Entidades
import { Customer } from '../../customers/entities/customer.entity';

// Servicios / helpers
import { Auth, GetCustomer, Resource } from '../../../auth/decorators';
import { IsVerifyGuard } from '../guards/is-verify.guard';
import { IsPenaltyGuard } from '../guards/is-penalty.guard';
import { NoActiveReservationGuard } from '../guards/no-active-reservation.guard';
import { TicketsInAppService } from './tickets-in-app.service';

//!
@Resource(ValidResourses.TICKET_APP)
@ApiBearerAuth('access-token')
//!

@ApiTags('Tickets: In App')
@Controller('tickets/in-app')
export class TicketsInAppController {
  constructor(private readonly ticketsInAppService: TicketsInAppService) {}

  //? ============================================================================================== */
  //?                                        Create                                                  */
  //? ============================================================================================== */

  //!
  @UseGuards(IsVerifyGuard, IsPenaltyGuard, NoActiveReservationGuard)
  @Auth()
  //!
  @Post()
  create(@Body() dto: CreateTicketInAppDto, @GetCustomer() customer: Customer) {
    return this.ticketsInAppService.create(dto, customer);
  }

  //? ============================================================================================== */
  //?                                         Cancel                                                 */
  //? ============================================================================================== */

  //!
  @UseGuards(IsVerifyGuard)
  @Auth()
  //!
  @Post('cancel/:id')
  cancel(
    @Param('id', ParseIntPipe) ticketId: number,
    @GetCustomer() customer: Customer,
  ) {
    return this.ticketsInAppService.cancel(ticketId, customer);
  }

  //? ============================================================================================== */
  //?                                       FindAll                                                  */
  //? ============================================================================================== */

  //!
  @UseGuards(IsVerifyGuard)
  @Auth()
  //!
  @Get('all')
  findAll(@GetCustomer() customer: Customer) {
    return this.ticketsInAppService.findAll(customer);
  }

  //? ============================================================================================== */
  //?                        Get_Active_Reservation                                                  */
  //? ============================================================================================== */

  //!
  @UseGuards(IsVerifyGuard)
  @Auth()
  //!
  @Get('get-active-reservation')
  getActiveReservation(@GetCustomer() customer: Customer) {
    return this.ticketsInAppService.getActiveReservation(customer);
  }

  //? ============================================================================================== */
  //?                                  Download_PDF                                                  */
  //? ============================================================================================== */

  //! cada descarga levanta un Chromium (puppeteer): se limita por IP
  //!
  @UseGuards(ThrottlerGuard, IsVerifyGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Auth()
  //!
  @Get(':id/pdf')
  async downloadPdf(
    @Param('id', ParseIntPipe) ticketId: number,
    @GetCustomer() customer: Customer,
  ) {
    const { pdf, fileName } = await this.ticketsInAppService.downloadPdf(
      ticketId,
      customer,
    );

    return new StreamableFile(pdf, {
      type: 'application/pdf',
      disposition: `attachment; filename="${fileName}"`,
    });
  }

  //? ============================================================================================== */
  //?                                       FindOne                                                  */
  //? ============================================================================================== */

  //!
  @UseGuards(IsVerifyGuard)
  @Auth()
  //!
  @Get(':id')
  findOne(
    @Param('id', ParseIntPipe) ticketId: number,
    @GetCustomer() customer: Customer,
  ) {
    return this.ticketsInAppService.findOne(ticketId, customer);
  }

  //? ============================================================================================== */
  //?                                 Assign-Billing                                                 */
  //? ============================================================================================== */

  //!
  @UseGuards(IsVerifyGuard)
  @Auth()
  //!
  @Patch('billing/:id')
  assignBilling(
    @Param('id', ParseIntPipe) ticketId: number,
    @Body() dto: AssignBillingDto,
    @GetCustomer() customer: Customer,
  ) {
    return this.ticketsInAppService.assignBilling(ticketId, dto, customer);
  }

  //? ============================================================================================== */
  //?                               Assign-Passenger                                                 */
  //? ============================================================================================== */

  //!
  @UseGuards(IsVerifyGuard)
  @Auth()
  //!
  @Post('assign-passenger')
  assignOccupant(
    @Body() dto: AssignPassengersBatchInAppDto,
    @GetCustomer() customer: Customer,
  ) {
    return this.ticketsInAppService.assignPassenger(dto, customer);
  }
}
