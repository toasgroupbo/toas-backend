// Nest framework
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

// Librerías externas
import { In, Repository } from 'typeorm';

// Tipos (interfaces + enums)
import { TicketStatus } from '../enums';
import { TravelStatus } from 'src/modules/travels/enums';

// Entidades
import { Ticket } from '../entities/ticket.entity';

// Servicios / helpers
import {
  maskCi,
  formatTicketNumber,
  PUBLIC_TICKET_HOURS_AFTER_CLOSE,
} from '../helpers/ticket-public.helper';

//! estados que se muestran en la consulta pública: una reserva que nunca se pagó no es un ticket
const PUBLIC_STATUSES = [TicketStatus.SOLD, TicketStatus.CANCELLED];

@Injectable()
export class TicketsPublicService {
  constructor(
    @InjectRepository(Ticket)
    private readonly ticketRepository: Repository<Ticket>,
  ) {}

  //? ============================================================================================== */
  //?                                   FindByToken                                                  */
  //? ============================================================================================== */

  //! la ve cualquiera que tenga el QR: solo datos del viaje, nombres de pasajeros y CI enmascarado.
  //! Nunca email, teléfono, facturación ni montos. Mismo 404 si no existe o si ya venció
  async findByToken(publicToken: string) {
    const ticket = await this.ticketRepository.findOne({
      where: { publicToken, status: In(PUBLIC_STATUSES) },
      relations: {
        travel: {
          company: true,
          route: {
            officeOrigin: { place: true },
            officeDestination: { place: true },
          },
        },
      },
    });

    if (!ticket) throw new NotFoundException('Ticket not found');

    const availableUntil = this.getAvailableUntil(ticket);
    if (availableUntil && availableUntil <= new Date()) {
      throw new NotFoundException('Ticket not found');
    }

    const { travel } = ticket;
    const snap = ticket.travelSnapshot;

    return {
      ticketNumber: formatTicketNumber(ticket.id),
      status: ticket.status === TicketStatus.SOLD ? 'valid' : 'cancelled',
      cancelledAt: ticket.cancelledAt ?? null,
      availableUntil,

      travel: {
        companyName: snap?.companyName ?? travel.company?.name ?? null,
        origin: snap?.origin ?? {
          officeName: travel.route?.officeOrigin?.name ?? null,
          address: travel.route?.officeOrigin?.address ?? null,
          placeName: travel.route?.officeOrigin?.place?.name ?? null,
        },
        destination: snap?.destination ?? {
          officeName: travel.route?.officeDestination?.name ?? null,
          address: travel.route?.officeDestination?.address ?? null,
          placeName: travel.route?.officeDestination?.place?.name ?? null,
        },
        //! horario en vivo: si el viaje se reprograma, el ticket muestra el horario nuevo
        departureTime: travel.departure_time,
        arrivalTime: travel.arrival_time,
        lane: travel.lane ?? null,
        status: travel.travel_status,
      },

      //! copia de los asientos del ticket (sobrevive a la cancelación)
      seats: (ticket.seats ?? []).map((seat) => ({
        seatNumber: seat.seatNumber,
        passenger: seat.passenger
          ? { name: seat.passenger.name, ci: maskCi(seat.passenger.ci) }
          : null,
      })),
    };
  }

  //? ============================================================================================== */
  //?                                      Functions                                                 */
  //? ============================================================================================== */

  //! hasta cuándo responde la consulta (null = sin vencimiento todavía):
  //! - ticket anulado: 24 h después de anularse (sin fecha de anulación, tickets viejos: ya vencida)
  //! - viaje cerrado: 24 h después del cierre
  //! - viaje activo: sigue disponible
  private getAvailableUntil(ticket: Ticket): Date | null {
    const hours = PUBLIC_TICKET_HOURS_AFTER_CLOSE * 60 * 60 * 1000;

    if (ticket.status === TicketStatus.CANCELLED) {
      return ticket.cancelledAt
        ? new Date(new Date(ticket.cancelledAt).getTime() + hours)
        : new Date(0);
    }

    if (ticket.travel.travel_status === TravelStatus.CLOSED) {
      return ticket.travel.closedAt
        ? new Date(new Date(ticket.travel.closedAt).getTime() + hours)
        : new Date(0);
    }

    return null;
  }
}
