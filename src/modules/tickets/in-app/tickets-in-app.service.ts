// Nest framework
import {
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

// Librerías externas
import {
  In,
  DataSource,
  Repository,
  QueryRunner,
  EntityManager,
} from 'typeorm';

// Tipos (interfaces + enums)
import { SeatStatus } from 'src/common/enums';
import { TravelStatus } from 'src/modules/travels/enums';
import { PaymentType, TicketStatus, TicketType } from '../enums';

// DTOs
import {
  AssignBillingDto,
  CreateTicketInAppDto,
  AssignPassengersBatchInAppDto,
} from '../dto';

// Entidades
import { Ticket } from '../entities/ticket.entity';
import { Travel } from '../../travels/entities/travel.entity';
import { Customer } from '../../customers/entities/customer.entity';
import {
  PaymentQR,
  PaymentStatusEnum,
} from '../../payments/entities/payment-qr.entity';

// Servicios / helpers
import { handleDBExceptions } from 'src/common/helpers/handleDBExceptions';
import { TicketsService } from '../tickets.service';
import { BillingsService } from '../billings.service';
import { buildBillingSnapshot } from '../helpers/ticket-snapshots.helper';
import { findActiveReservation } from '../helpers/active-reservation.helper';
import { WalletService } from 'src/modules/wallet/wallet.service';
import { TicketExpirationService } from '../ticket-expiration.service';
import { PenaltiesService } from 'src/modules/customers/penalties.service';
import { PhoneRequiredException } from 'src/auth/exceptions/phone-required.exception';

@Injectable()
export class TicketsInAppService {
  constructor(
    @InjectRepository(Ticket)
    private readonly ticketRepository: Repository<Ticket>,

    private readonly ticketExpirationService: TicketExpirationService,

    private readonly ticketsService: TicketsService,

    private readonly walletService: WalletService,

    private readonly billingsService: BillingsService,

    private readonly penaltiesService: PenaltiesService,

    private dataSource: DataSource,
  ) {}

  //? ============================================================================================== */
  //?                                         Create                                                 */
  //? ============================================================================================== */

  async create(dto: CreateTicketInAppDto, buyer: Customer) {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      await this.assertNoActiveReservation(buyer, queryRunner.manager);

      const contactPhone = await this.resolveContactPhone(
        buyer,
        dto.contactPhone,
        queryRunner.manager,
      );

      const travel = await this.ticketsService.findActiveTravel(
        dto.travelId,
        queryRunner.manager,
        { beforeDeparture: true },
      );

      const ticket = await this.ticketsService.createTicketBase({
        dto,
        buyer,
        type: TicketType.IN_APP,
        paymentType: PaymentType.QR,
        travel,
        contactPhone,
        manager: queryRunner.manager,
      });

      //! Penalty
      await this.registerPenalty(buyer, queryRunner.manager);

      await queryRunner.commitTransaction();
      return ticket;
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  //? ============================================================================================== */

  //! NoActiveReservationGuard corre antes y fuera de esta transacción: dos pedidos a la vez
  //! (doble toque) pasaban los dos y el cliente quedaba con dos reservas. El lock del customer
  //! encola el segundo pedido hasta que el primero termina, y ahí ya ve la reserva creada
  private async assertNoActiveReservation(
    buyer: Customer,
    manager: EntityManager,
  ): Promise<void> {
    await manager
      .createQueryBuilder(Customer, 'customer')
      .setLock('pessimistic_write')
      .where('customer.id = :id', { id: buyer.id })
      .getOne();

    if (await findActiveReservation(manager, buyer.id)) {
      throw new ConflictException('You already have an active reservation');
    }
  }

  //? ============================================================================================== */

  //! teléfono de contacto de la compra: el que manda la app (y se guarda en el perfil para las
  //! próximas compras) o, si no manda, el del perfil. Sin ninguno de los dos no se reserva.
  //! El customer ya está bloqueado por assertNoActiveReservation
  private async resolveContactPhone(
    buyer: Customer,
    contactPhone: string | undefined,
    manager: EntityManager,
  ): Promise<string> {
    if (contactPhone) {
      await manager.update(Customer, buyer.id, { phone: contactPhone });
      return contactPhone;
    }

    const customer = await manager.findOne(Customer, {
      where: { id: buyer.id },
      select: { id: true, phone: true },
    });

    const profilePhone = customer?.phone?.trim();
    if (!profilePhone) throw new PhoneRequiredException();

    return profilePhone;
  }

  //? ============================================================================================== */

  private async registerPenalty(
    buyer: Customer,
    manager: EntityManager,
  ): Promise<void> {
    await this.penaltiesService.registerFailure(buyer, manager);
  }

  //? ============================================================================================== */
  //?                                       FindAll                                                  */
  //? ============================================================================================== */

  async findAll(customer: Customer) {
    return await this.dataSource.transaction(async (manager) => {
      //! solo los viajes donde el customer tiene reservas sin pagar: son los únicos que pueden
      //! cambiar al vencer (antes se recorrían todos los viajes de su historial, una query por viaje)
      const travelsToExpire = await manager.find(Travel, {
        select: { id: true },
        where: {
          tickets: {
            buyer: { id: customer.id },
            status: In([TicketStatus.RESERVED, TicketStatus.PENDING_PAYMENT]),
          },
        },
      });

      for (const travel of travelsToExpire) {
        await this.ticketExpirationService.expireTravelIfNeeded(
          travel.id,
          manager,
        );
      }

      const tickets = await manager.find(Ticket, {
        where: {
          buyer: { id: customer.id },
        },
        relations: {
          travel: {
            bus: { busType: true, company: true },
            route: { officeOrigin: true, officeDestination: true },
            company: true,
          },
        },
      });

      const now = new Date();

      return tickets.map((ticket) => {
        const { departure_time, company, travel_status } = ticket.travel;
        const cutoff = new Date(
          departure_time.getTime() -
            company.hours_before_closing * 60 * 60 * 1000,
        );
        return {
          ...ticket,
          past: departure_time < now,
          cancelable: cutoff,
          closed: travel_status === TravelStatus.CLOSED,
        };
      });
    });
  }

  //? ============================================================================================== */
  //?                                       FindOne                                                  */
  //? ============================================================================================== */

  async findOne(ticketId: number, customer: Customer) {
    return await this.dataSource.transaction(async (manager) => {
      const ticket = await manager.findOne(Ticket, {
        where: { id: ticketId, buyer: { id: customer.id } },
        relations: { travel: { company: true } },
      });

      if (!ticket) throw new NotFoundException('Ticket not Found');

      await this.ticketExpirationService.expireTravelIfNeeded(
        ticket.travel.id,
        manager,
      );

      const updatedTicket = await manager.findOne(Ticket, {
        where: { id: ticketId },
        relations: {
          travel: {
            bus: { company: true, busType: true },
            route: { officeDestination: true, officeOrigin: true },
            company: true,
          },
          travelSeats: true,
        },
      });

      if (!updatedTicket) throw new NotFoundException('Ticket not Found');

      const now = new Date();
      const { departure_time, company, travel_status } = updatedTicket.travel;
      const cutoff = new Date(
        departure_time.getTime() -
          company.hours_before_closing * 60 * 60 * 1000,
      );

      return {
        ...updatedTicket,
        past: departure_time < now,
        cancelable: cutoff,
        closed: travel_status === TravelStatus.CLOSED,
      };
    });
  }

  //? ============================================================================================== */
  //?                                  Download_PDF                                                  */
  //? ============================================================================================== */

  async downloadPdf(ticketId: number, customer: Customer) {
    return this.ticketsService.generateTicketPdfForCustomer(ticketId, customer);
  }

  //? ============================================================================================== */
  //?                                        Cancel                                                  */
  //? ============================================================================================== */

  async cancel(ticketId: number, customer: Customer) {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const ticket = await this.findCancelableTicket(
        ticketId,
        customer,
        queryRunner,
      );

      if (ticket.travel.travel_status !== TravelStatus.ACTIVE) {
        throw new BadRequestException(
          `Travel ${ticket.travel.id} is not active`,
        );
      }
      if (ticket.travel.enabled === false) {
        throw new BadRequestException(
          `Travel ${ticket.travel.id} is not enabled`,
        );
      }

      // La ventana de cierre (hours_before_closing) solo restringe la cancelación
      // de tickets ya pagados (SOLD). Los RESERVED/PENDING_PAYMENT nunca se cobraron,
      // por lo que se pueden cancelar en cualquier momento antes de la salida.
      if (ticket.status === TicketStatus.SOLD) {
        this.assertWithinOperatingWindow(ticket.travel);
      }

      //! wallet
      if (ticket.buyer) {
        if (ticket.status === TicketStatus.SOLD) {
          // Venta ya cobrada (wallet + QR): se acredita todo, con penalidad de comisión
          await this.walletService.creditFromTicketCancel(
            ticket,
            ticket.buyer,
            true,
            queryRunner.manager,
          );
        } else {
          // RESERVED / PENDING_PAYMENT: el QR nunca se pagó, solo se revierte
          // el monto de wallet que ya fue debitado al generar el QR (si existe)
          await this.walletService.restoreCreditsFromExpiredTicket(
            ticket,
            ticket.buyer,
            queryRunner.manager,
            'ticket_cancelled',
          );
        }
      }
      //! wallet

      //! payment qr
      if (
        ticket.paymentQr &&
        ticket.paymentQr.status === PaymentStatusEnum.PENDING
      ) {
        ticket.paymentQr.status = PaymentStatusEnum.CANCELLED;
        await queryRunner.manager.save(PaymentQR, ticket.paymentQr);
      }
      //! payment qr

      this.changeTicketState(ticket, TicketStatus.CANCELLED);

      await queryRunner.manager.save(Ticket, ticket);

      await queryRunner.commitTransaction();

      return {
        message: 'Ticket canceled successfully',
        ticket,
      };
    } catch (error) {
      await queryRunner.rollbackTransaction();
      handleDBExceptions(error);
    } finally {
      await queryRunner.release();
    }
  }

  //? ============================================================================================== */
  //?                        Get_Active_Reservation                                                  */
  //? ============================================================================================== */

  async getActiveReservation(customer: Customer) {
    const ticket = await this.ticketRepository
      .createQueryBuilder('ticket')
      .leftJoinAndSelect('ticket.paymentQr', 'paymentQr')
      .where('ticket.buyerId = :buyerId', {
        buyerId: customer.id,
      })
      .andWhere('ticket.status IN (:...statuses)', {
        statuses: [TicketStatus.RESERVED, TicketStatus.PENDING_PAYMENT],
      })
      .andWhere('ticket.type = :type', { type: TicketType.IN_APP })
      .andWhere(
        '(ticket.reserve_expiresAt IS NULL OR ticket.reserve_expiresAt > NOW())',
      )
      .getOne();

    return ticket ?? null;
  }

  //? ============================================================================================== */
  //?                               Assign_Passenger                                                 */
  //? ============================================================================================== */

  async assignBilling(
    ticketId: number,
    dto: AssignBillingDto,
    customer: Customer,
  ) {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const manager = queryRunner.manager;

      const ticket = await manager.findOne(Ticket, {
        where: { id: ticketId },
        lock: { mode: 'pessimistic_write' },
      });

      //! el ticket tiene que ser del customer logueado (se chequea aparte: el lock
      //! FOR UPDATE no admite el LEFT JOIN que agregaría filtrar por buyer en la misma query)
      const isOwner =
        !!ticket &&
        (await manager.exists(Ticket, {
          where: { id: ticketId, buyer: { id: customer.id } },
        }));

      if (!ticket || !isOwner) {
        throw new NotFoundException('Ticket not found');
      }

      // Solo tickets creados desde la APP
      if (ticket.type !== TicketType.IN_APP) {
        throw new BadRequestException(
          'Only app tickets can assign billing later',
        );
      }

      if (ticket.status !== TicketStatus.RESERVED) {
        throw new BadRequestException(
          'Cannot assign billing to a processed ticket',
        );
      }

      const billing = await this.billingsService.createOrUpdateBilling(
        dto.billing,
        manager,
      );

      //  Asignar billing al ticket (+ copia: la fila de billings se comparte por CI y se pisa)
      ticket.billing = billing;
      ticket.billingSnapshot = buildBillingSnapshot(billing);

      await manager.save(ticket);
      await queryRunner.commitTransaction();

      return {
        message: 'Billing assigned successfully',
        ticket: ticket,
        billing: billing,
      };
    } catch (error) {
      await queryRunner.rollbackTransaction();
      handleDBExceptions(error);
    } finally {
      await queryRunner.release();
    }
  }

  //? ============================================================================================== */
  //?                               Assign_Passenger                                                 */
  //? ============================================================================================== */

  async assignPassenger(
    dto: AssignPassengersBatchInAppDto,
    customer: Customer,
  ) {
    return this.ticketsService.assignPassengerBase({
      customer,
      passengers: dto.passengers,
      ticketId: dto.ticketId,
    });
  }

  //? ============================================================================================== */
  //?                                      Functions                                                 */
  //? ============================================================================================== */

  private async findCancelableTicket(
    ticketId: number,
    customer: Customer,
    queryRunner: QueryRunner,
  ): Promise<Ticket> {
    const ticket = await queryRunner.manager
      .createQueryBuilder(Ticket, 'ticket')
      .setLock('pessimistic_write')
      .innerJoinAndSelect('ticket.travelSeats', 'travelSeats')
      .innerJoinAndSelect('ticket.travel', 'travel')
      .innerJoinAndSelect('travel.company', 'company')
      .innerJoinAndSelect('ticket.buyer', 'buyer')
      .where('ticket.id = :ticketId', { ticketId })
      .andWhere('ticket.buyerId = :buyerId', {
        buyerId: customer.id,
      })
      .andWhere('ticket.status IN (:...statuses)', {
        statuses: [
          TicketStatus.SOLD,
          TicketStatus.RESERVED,
          TicketStatus.PENDING_PAYMENT,
        ],
      })
      .andWhere('ticket.type = :type', {
        type: TicketType.IN_APP,
      })
      .andWhere(
        '(ticket.reserve_expiresAt IS NULL OR ticket.reserve_expiresAt > NOW())',
      )
      .getOne();

    if (!ticket) {
      throw new NotFoundException('Ticket not found or expired');
    }

    // Se bloquea aparte porque un LEFT JOIN con FOR UPDATE no es válido en Postgres
    const paymentQr = await queryRunner.manager
      .createQueryBuilder(PaymentQR, 'paymentQr')
      .setLock('pessimistic_write')
      .innerJoin('paymentQr.ticket', 'pqTicket')
      .where('pqTicket.id = :ticketId', { ticketId: ticket.id })
      .getOne();

    ticket.paymentQr = paymentQr ?? undefined;

    return ticket;
  }

  //? ============================================================================================== */

  private changeTicketState(ticket: Ticket, newStatus: TicketStatus): void {
    const previousStatus = ticket.status;
    ticket.status = newStatus;

    switch (newStatus) {
      case TicketStatus.CANCELLED:
        this.applyCancelledState(ticket, previousStatus);
        break;
    }
  }

  //? ============================================================================================== */

  private applyCancelledState(
    ticket: Ticket,
    previousStatus: TicketStatus,
  ): void {
    ticket.reserve_expiresAt = null;
    ticket.cancelledAt = new Date();

    if (
      previousStatus === TicketStatus.RESERVED ||
      previousStatus === TicketStatus.PENDING_PAYMENT
    ) {
      ticket.deletedAt = new Date();
    }

    for (const seat of ticket.travelSeats) {
      seat.status = SeatStatus.AVAILABLE;
      seat.ticket = null;
      seat.price = '0';
      seat.passenger = null;
    }
  }

  //? ============================================================================================== */

  private assertWithinOperatingWindow(travel: Travel): void {
    const cutoff = new Date(
      travel.departure_time.getTime() -
        travel.company.hours_before_closing * 60 * 60 * 1000,
    );
    if (new Date() >= cutoff) {
      throw new BadRequestException(
        `This travel is no longer available for app operations ${travel.company.hours_before_closing}h before departure`,
      );
    }
  }
}
