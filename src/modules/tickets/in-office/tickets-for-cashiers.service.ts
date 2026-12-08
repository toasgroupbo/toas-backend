// Nest framework
import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';

// Librerías externas
import { DataSource, QueryRunner } from 'typeorm';

// Tipos (interfaces + enums)
import { SeatStatus } from 'src/common/enums';
import { PaymentType, TicketStatus, TicketType } from '../enums';

// DTOs
import {
  CreateTicketInOfficeDto,
  AssignPassengersBatchInOfficeDto,
} from '../dto';
import { TicketForCashierFilterDto } from '../pagination/ticket-for-cashier-pagination.dto';

// Entidades
import { Ticket } from '../entities/ticket.entity';
import { User } from '../../users/entities/user.entity';

// Servicios / helpers
import { handleDBExceptions } from 'src/common/helpers/handleDBExceptions';
import { TicketsService } from '../tickets.service';
import { BillingsService } from '../billings.service';

@Injectable()
export class TicketsForCashierService {
  constructor(
    private readonly ticketsService: TicketsService,

    private readonly billingService: BillingsService,

    private dataSource: DataSource,
  ) {}

  //? ============================================================================================== */
  //?                                          Create                                                */
  //? ============================================================================================== */

  async create(dto: CreateTicketInOfficeDto, cashier: User) {
    const companyId = this.getCashierCompanyId(cashier);

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      //! el cajero solo vende en viajes de su empresa
      const travel = await this.ticketsService.findActiveTravel(
        dto.travelId,
        queryRunner.manager,
        { companyId },
      );

      const billing = await this.billingService.createOrUpdateBilling(
        dto.billing,
        queryRunner.manager,
      );

      const ticket = await this.ticketsService.createTicketBase({
        dto,
        user: cashier,
        type: TicketType.IN_OFFICE,
        paymentType: dto.payment_type,
        travel,
        billing, //! se manda el billing
        manager: queryRunner.manager,
      });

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
  //?                                      Confirm                                                   */
  //? ============================================================================================== */

  async confirm(ticketId: number, cashier: User) {
    const companyId = this.getCashierCompanyId(cashier);

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const ticket = await this.findConfirmableTicket(
        ticketId,
        companyId,
        queryRunner,
      );

      this.changeTicketState(ticket, TicketStatus.SOLD);

      await queryRunner.manager.save(Ticket, ticket);
      await queryRunner.commitTransaction();

      return {
        message: 'Ticket payment confirmed successfully',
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
  //?                                        Cancel                                                  */
  //? ============================================================================================== */

  async cancel(ticketId: number, cashier: User) {
    const companyId = this.getCashierCompanyId(cashier);

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const ticket = await this.findCancelableTicket(
        ticketId,
        companyId,
        queryRunner,
      );

      if (!this.isTicketCancelable(ticket)) {
        throw new BadRequestException(
          `Cannot cancel a ticket with status "${ticket.status}"`,
        );
      }

      this.changeTicketState(ticket, TicketStatus.CANCELLED, cashier);

      await queryRunner.manager.save(Ticket, ticket);
      await queryRunner.commitTransaction();

      //! la clave se llama ticketId pero trae el ticket entero: el front ya la consume así
      return {
        message: 'Ticket canceled successfully',
        ticketId: ticket,
      };
    } catch (error) {
      await queryRunner.rollbackTransaction();
      handleDBExceptions(error);
    } finally {
      await queryRunner.release();
    }
  }

  //? ============================================================================================== */
  //?                                        FindAll                                                 */
  //? ============================================================================================== */

  async findAll(
    travelId: number,
    cashier: User,
    filters: TicketForCashierFilterDto,
  ) {
    //! solo viajes de la empresa del cajero (antes no filtraba: veía tickets de cualquier empresa)
    return this.ticketsService.findAll(
      this.getCashierCompanyId(cashier),
      travelId,
      filters,
      cashier,
    );
  }

  //? ============================================================================================== */
  //?                                        FindOne                                                 */
  //? ============================================================================================== */

  async findOne(ticketId: number, cashier: User) {
    return this.ticketsService.findOne(
      this.getCashierCompanyId(cashier),
      ticketId,
      cashier,
    );
  }

  //? ============================================================================================== */
  //?                               Assign_Passenger                                                 */
  //? ============================================================================================== */

  async assignPassenger(dto: AssignPassengersBatchInOfficeDto, cashier: User) {
    return this.ticketsService.assignPassengerBase({
      passengers: dto.passengers,
      ticketId: dto.ticketId,
      companyId: this.getCashierCompanyId(cashier),
    });
  }

  //? ============================================================================================== */
  //?                                      Functions                                                 */
  //? ============================================================================================== */

  //! sin empresa no se puede acotar nada: se rechaza en lugar de dejar el filtro vacío
  //! (un where con company.id undefined en TypeORM no filtra y devolvería todo)
  private getCashierCompanyId(cashier: User): number {
    const companyId = cashier.office?.company?.id;

    if (!companyId) {
      throw new ForbiddenException('The company could not be determined.');
    }

    return companyId;
  }

  //? ============================================================================================== */

  private async findConfirmableTicket(
    ticketId: number,
    companyId: number,
    queryRunner: QueryRunner,
  ): Promise<Ticket> {
    const ticket = await queryRunner.manager
      .createQueryBuilder(Ticket, 'ticket')
      //! FOR UPDATE OF ticket y sus asientos: antes también bloqueaba la fila del viaje (por el join)
      //! y frenaba todas las ventas de ese viaje mientras durara la confirmación o la cancelación
      .setLock('pessimistic_write', undefined, ['ticket', 'travelSeats'])

      .innerJoinAndSelect('ticket.travelSeats', 'travelSeats')
      .innerJoinAndSelect('ticket.travel', 'travel')

      //! empresa del viaje, igual que findAll/findOne (antes se filtraba por la empresa del bus)
      .where('ticket.id = :ticketId', { ticketId })
      .andWhere('travel.companyId = :companyId', { companyId })
      .andWhere('ticket.status = :status', {
        status: TicketStatus.RESERVED,
      })
      .andWhere('ticket.type = :type', {
        type: TicketType.IN_OFFICE,
      })
      .andWhere('ticket.payment_type = :payment_type', {
        payment_type: PaymentType.CASH,
      })
      .andWhere('(ticket.reserve_expiresAt > NOW())')
      .getOne();

    if (!ticket) {
      throw new NotFoundException(
        'Ticket not found, expired, or not in a confirmable state',
      );
    }
    return ticket;
  }

  //? ============================================================================================== */

  private async findCancelableTicket(
    ticketId: number,
    companyId: number,
    queryRunner: QueryRunner,
  ): Promise<Ticket> {
    const ticket = await queryRunner.manager
      .createQueryBuilder(Ticket, 'ticket')
      //! FOR UPDATE OF ticket y sus asientos: antes también bloqueaba la fila del viaje (por el join)
      //! y frenaba todas las ventas de ese viaje mientras durara la confirmación o la cancelación
      .setLock('pessimistic_write', undefined, ['ticket', 'travelSeats'])

      .innerJoinAndSelect('ticket.travelSeats', 'travelSeats')
      .innerJoinAndSelect('ticket.travel', 'travel')

      //! empresa del viaje, igual que findAll/findOne (antes se filtraba por la empresa del bus)
      .where('ticket.id = :ticketId', { ticketId })
      .andWhere('travel.companyId = :companyId', { companyId })
      .andWhere('ticket.status IN (:...statuses)', {
        statuses: [
          TicketStatus.SOLD,
          TicketStatus.RESERVED,
          TicketStatus.PENDING_PAYMENT,
        ],
      })
      .andWhere('ticket.type = :type', {
        type: TicketType.IN_OFFICE,
      })
      .andWhere(
        '(ticket.reserve_expiresAt IS NULL OR ticket.reserve_expiresAt > NOW())',
      )
      .getOne();

    if (!ticket) {
      throw new NotFoundException('Ticket not found or expired');
    }

    return ticket;
  }

  //? ============================================================================================== */

  private changeTicketState(
    ticket: Ticket,
    newStatus: TicketStatus,
    cashier?: User,
  ): void {
    const currentStatus = ticket.status;

    ticket.status = newStatus;

    switch (newStatus) {
      case TicketStatus.SOLD:
        this.applySoldState(ticket);
        break;

      case TicketStatus.CANCELLED:
        this.applyCancelledState(ticket, currentStatus, cashier);
        break;
    }
  }

  //? ============================================================================================== */

  private applySoldState(ticket: Ticket): void {
    ticket.reserve_expiresAt = null;

    for (const seat of ticket.travelSeats) {
      seat.status = SeatStatus.SOLD;
    }
  }

  //? ============================================================================================== */

  private applyCancelledState(
    ticket: Ticket,
    previousStatus: TicketStatus,
    cashier?: User,
  ): void {
    ticket.reserve_expiresAt = null;
    ticket.cancelledAt = new Date();
    ticket.canceledBy = cashier || null;

    if (
      previousStatus === TicketStatus.RESERVED ||
      previousStatus === TicketStatus.PENDING_PAYMENT
    ) {
      ticket.deletedAt = new Date();
    }

    for (const seat of ticket.travelSeats) {
      seat.status = SeatStatus.AVAILABLE;
      seat.price = '0';
      seat.ticket = null;
      seat.passenger = null;
    }
  }

  //? ============================================================================================== */

  private isTicketCancelable(ticket: Ticket): boolean {
    return [
      TicketStatus.RESERVED,
      TicketStatus.SOLD,
      TicketStatus.PENDING_PAYMENT,
    ].includes(ticket.status);
  }
}
