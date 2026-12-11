// Nest framework
import {
  Get,
  Param,
  UseGuards,
  Controller,
  ParseUUIDPipe,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';

// Librerías externas
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';

// Servicios / helpers
import { TicketsPublicService } from './tickets-public.service';

//! SIN @Auth a propósito: es la consulta web del QR del ticket (la página la arma el front en
//! FRONTEND_URL/ticket/:token). El token es un UUID aleatorio, no el id del ticket
@ApiTags('Tickets: Public')
@Controller('public/tickets')
export class TicketsPublicController {
  constructor(private readonly ticketsPublicService: TicketsPublicService) {}

  //? ============================================================================================== */
  //?                                   FindByToken                                                  */
  //? ============================================================================================== */

  //! límite por IP: frena a quien intente adivinar tokens
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get(':token')
  findByToken(@Param('token', new ParseUUIDPipe()) token: string) {
    return this.ticketsPublicService.findByToken(token);
  }
}
