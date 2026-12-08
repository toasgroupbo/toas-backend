// Nest framework
import { Injectable } from '@nestjs/common';

// Librerías externas
import { EntityManager, In } from 'typeorm';

// Tipos (interfaces + enums)
import { SeatStatus } from 'src/common/enums';
import { TicketStatus } from './enums';

// Entidades
import { Ticket } from './entities/ticket.entity';

// Servicios / helpers
import { WalletService } from '../wallet/wallet.service';

@Injectable()
export class TicketExpirationService {
  constructor(private readonly walletService: WalletService) {}

  //? ============================================================================================== */
  //?                           ExpireTravelIfNeeded                                                 */
  //? ============================================================================================== */

  //! no hay cron: las reservas vencidas se liberan "a demanda", cada vez que se lee o se vende un viaje
  async expireTravelIfNeeded(travelId: number, manager: EntityManager) {
    //! lock de los tickets vencidos (sin joins) antes de tocarlos: si justo llega el pago de uno,
    //! el callback del QR (que también lo bloquea) espera, o este lo ve ya SOLD y no lo vence.
    //! Antes un pago que llegaba en ese instante podía quedar pisado como EXPIRED
    const locked = await manager
      .createQueryBuilder(Ticket, 'ticket')
      .setLock('pessimistic_write')
      .select('ticket.id')
      .where('ticket.travelId = :travelId', { travelId })
      .andWhere('ticket.status IN (:...statuses)', {
        statuses: [TicketStatus.RESERVED, TicketStatus.PENDING_PAYMENT],
      })
      .andWhere('ticket.reserve_expiresAt < NOW()')
      .getMany();

    if (!locked.length) return;

    const expiredTickets = await manager.find(Ticket, {
      where: {
        id: In(locked.map((t) => t.id)),
        status: In([TicketStatus.RESERVED, TicketStatus.PENDING_PAYMENT]),
      },
      relations: { travelSeats: true, buyer: true },
    });

    for (const ticket of expiredTickets) {
      if (Number(ticket.wallet_amount) > 0 && ticket.buyer) {
        await this.walletService.restoreCreditsFromExpiredTicket(
          ticket,
          ticket.buyer,
          manager,
        );
      }

      for (const seat of ticket.travelSeats) {
        seat.status = SeatStatus.AVAILABLE;
        seat.ticket = null;
        seat.price = '0';
        seat.passenger = null;
      }
      await manager.save(ticket.travelSeats);

      //! update y no save(ticket): con el cascade de travelSeats, save() volvía a enganchar
      //! los asientos recién liberados al ticket vencido
      await manager.update(Ticket, ticket.id, {
        status: TicketStatus.EXPIRED,
        deletedAt: new Date(),
      });
    }
  }
}
