// Librerías externas
import { Brackets, EntityManager } from 'typeorm';

// Tipos (interfaces + enums)
import { TicketType } from '../enums/ticket-type.enum';
import { TicketStatus } from '../enums/ticket-status.enum';

// Entidades
import { Ticket } from '../entities/ticket.entity';

//! reserva sin pagar y sin vencer de un customer en la app (la regla es una a la vez).
//! La usan NoActiveReservationGuard (chequeo rápido) y TicketsInAppService.create (dentro de la transacción)
export function findActiveReservation(
  manager: EntityManager,
  customerId: number,
): Promise<Ticket | null> {
  return manager
    .createQueryBuilder(Ticket, 'ticket')
    .where('ticket.buyerId = :buyerId', { buyerId: customerId })
    .andWhere('ticket.status IN (:...statuses)', {
      statuses: [TicketStatus.RESERVED, TicketStatus.PENDING_PAYMENT],
    })
    .andWhere('ticket.type = :type', { type: TicketType.IN_APP })
    .andWhere(
      new Brackets((qb) => {
        qb.where('ticket.reserve_expiresAt IS NULL').orWhere(
          'ticket.reserve_expiresAt > NOW()',
        );
      }),
    )
    .getOne();
}
