// Nest framework
import {
  Logger,
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

// Librerías externas
import {
  DataSource,
  Repository,
  EntityManager,
  FindOptionsWhere,
} from 'typeorm';

// Tipos (interfaces + enums)
import { SeatStatus } from 'src/common/enums';
import { TravelStatus } from '../travels/enums';
import { PaymentType, TicketStatus, TicketType } from './enums';

// Constantes
import { envs } from 'src/config/environments/environments';

// DTOs
import {
  BillingDto,
  CreateTicketInAppDto,
  CreateTicketInOfficeDto,
} from './dto';
import { PassengerSeatBatchDto } from './dto/assign-passengers-batch-in-app.dto';
import { TicketDocumentDto } from 'src/mail/dto/sendmail-payment-confirmation.dto';
import { TicketForCashierFilterDto } from './pagination/ticket-for-cashier-pagination.dto';

// Entidades
import { Ticket } from './entities/ticket.entity';
import { Billing } from './entities/billing.entity';
import { User } from '../users/entities/user.entity';
import { Travel } from '../travels/entities/travel.entity';
import { Penalty } from '../customers/entities/penalty.entity';
import { Customer } from '../customers/entities/customer.entity';
import { TravelSeat } from '../travels/entities/travel-seat.entity';

// Servicios / helpers
import { handleDBExceptions } from 'src/common/helpers/handleDBExceptions';
import { MailService } from 'src/mail/mail.service';
import { WalletService } from '../wallet/wallet.service';
import { PassengersService } from '../customers/passengers.service';
import { TicketExpirationService } from './ticket-expiration.service';
import {
  buildBillingSnapshot,
  buildSeatsSnapshot,
  buildTravelSnapshot,
} from './helpers/ticket-snapshots.helper';
import {
  ageAt,
  ADULT_AGE,
  toLaPazDate,
  isFutureBirthDate,
} from './helpers/passenger-age.helper';
import {
  formatTicketNumber,
  buildTicketVerifyUrl,
} from './helpers/ticket-public.helper';
import { AdultPassengerRequiredException } from 'src/auth/exceptions/adult-passenger-required.exception';

@Injectable()
export class TicketsService {
  private readonly logger = new Logger(TicketsService.name);

  constructor(
    @InjectRepository(Ticket)
    private readonly ticketRepository: Repository<Ticket>,

    private readonly ticketExpirationService: TicketExpirationService,
    private readonly passengersService: PassengersService,
    private readonly walletService: WalletService,
    private readonly mailService: MailService,
    private dataSource: DataSource,
  ) {}

  //? ============================================================================================== */
  //?                                          Create                                                */
  //? ============================================================================================== */

  async createTicketBase({
    dto,
    buyer,
    user,
    travel,
    type,
    paymentType,
    billing,
    contactPhone,
    manager,
  }: {
    dto: CreateTicketInAppDto | CreateTicketInOfficeDto;
    buyer?: Customer;
    user?: User;
    travel: Travel;
    type: TicketType;
    paymentType: PaymentType;
    billing?: Billing;
    contactPhone?: string;
    manager: EntityManager;
  }) {
    try {
      //! expira el asientos del travel
      await this.ticketExpirationService.expireTravelIfNeeded(
        travel.id,
        manager,
      );

      //! obtiene los asientos validos o genera error
      const seats = await this.getAndValidateAvailableSeats(
        travel.id,
        dto.seatSelections,
        manager,
      );

      //! se calculan los precios
      const { seatsWithPrices, totalPrice } =
        await this.calculateAndUpdateSeatPrices(
          seats,
          dto.seatSelections,
          travel,
          manager,
          billing,
        );

      //! comisión de la app: UNA por compra (sobre el precio promedio de un asiento), no una
      //! por asiento. Es a propósito (confirmado 2026-11-26): comprar 3 asientos no triplica la comisión
      const commissionPercentage =
        type === TicketType.IN_APP ? (travel.company?.commission_app ?? 0) : 0;
      const avgSeatPrice =
        seats.length > 0 ? totalPrice / seats.length : totalPrice;
      //! redondeada a centavos ANTES de sumarla: la columna guarda 2 decimales y, si el total se
      //! armaba con la comisión sin redondear, al cerrar el viaje (qr + wallet - commission) el
      //! neto del owner podía quedar 1 centavo corrido
      const commission = Math.round(avgSeatPrice * commissionPercentage) / 100;
      const totalTicketAmount = totalPrice + commission;

      //! se calcula los montos totales de qr y wallet
      const { walletAmount, qrAmount } = await this.resolvePaymentAmounts({
        type,
        buyer,
        totalTicketAmount,
        manager,
        paymentType,
      });

      //! datos del viaje tal como están al vender (empresa, oficinas) para el travelSnapshot
      const travelForSnapshot = await manager.findOne(Travel, {
        where: { id: travel.id },
        relations: {
          company: true,
          route: {
            officeOrigin: { place: true },
            officeDestination: { place: true },
          },
        },
      });

      //! se crea el ticket
      const ticket = manager.create(Ticket, {
        type,
        travel,
        buyer: buyer,
        soldBy: user,
        contactPhone: contactPhone ?? null,

        seats: buildSeatsSnapshot(seats),
        billingSnapshot: buildBillingSnapshot(billing),
        travelSnapshot: travelForSnapshot
          ? buildTravelSnapshot(travelForSnapshot)
          : null,

        travelSeats: seatsWithPrices,
        reserve_expiresAt: this.getReservationExpiry(),
        payment_type: paymentType,
        commission: commission.toFixed(2),

        total_price: totalPrice.toFixed(2),
        wallet_amount: walletAmount.toFixed(2),
        qr_amount: qrAmount.toFixed(2),
        status: TicketStatus.RESERVED,

        billing: billing,
      });

      return manager.save(ticket);
    } catch (error) {
      handleDBExceptions(error);
    }
  }

  //? ============================================================================================== */

  //! viaje en el que se puede vender. companyId: el cajero solo vende en viajes de su empresa.
  //! beforeDeparture: la app no vende con el viaje ya salido (el cajero sí, p. ej. en ruta)
  async findActiveTravel(
    travelId: number,
    manager: EntityManager,
    options: { companyId?: number; beforeDeparture?: boolean } = {},
  ): Promise<Travel> {
    const { companyId, beforeDeparture = false } = options;

    //! FOR SHARE del viaje (sin joins) hasta el fin de la compra: el cierre y la cancelación lo
    //! bloquean FOR UPDATE, así que esperan a que termine la compra (y la compra espera al cierre
    //! y después lo ve CLOSED). Antes podía quedar una reserva viva en un viaje cerrado
    await manager
      .createQueryBuilder(Travel, 'travel')
      .setLock('pessimistic_read')
      .where('travel.id = :travelId', { travelId })
      .getOne();

    const travel = await manager.findOne(Travel, {
      where: {
        id: travelId,
        ...(companyId && { company: { id: companyId } }),
      },
      relations: { bus: true, company: true },
    });

    if (!travel) {
      throw new NotFoundException(`Travel with ID ${travelId} not found`);
    }
    if (travel.travel_status !== TravelStatus.ACTIVE) {
      throw new BadRequestException(`Travel ${travelId} is not active`);
    }
    if (travel.enabled === false) {
      throw new BadRequestException(`Travel ${travelId} is not enabled`);
    }
    if (beforeDeparture && new Date() >= new Date(travel.departure_time)) {
      throw new BadRequestException(
        `This travel is no longer available for app operations`,
      );
    }
    return travel;
  }

  //? ============================================================================================== */

  private async resolvePaymentAmounts({
    type,
    buyer,
    totalTicketAmount,
    manager,
    paymentType,
  }: {
    type: TicketType;
    buyer?: Customer;
    totalTicketAmount: number;
    manager: EntityManager;
    paymentType: PaymentType;
  }) {
    let walletAmount = 0;
    let qrAmount = 0;

    // APP (wallet + QR)
    if (type === TicketType.IN_APP && buyer) {
      const availableBalance = await this.walletService.getAvailableBalance({
        customer: buyer,
        manager,
      });

      walletAmount = Math.min(availableBalance, totalTicketAmount);
      qrAmount = totalTicketAmount - walletAmount;
    }

    // OFICINA + QR
    else if (type === TicketType.IN_OFFICE && paymentType === PaymentType.QR) {
      qrAmount = totalTicketAmount;
    }

    //  OFICINA + CASH (no QR)
    else if (
      type === TicketType.IN_OFFICE &&
      paymentType === PaymentType.CASH
    ) {
      walletAmount = 0;
      qrAmount = 0;
    }

    return { walletAmount, qrAmount };
  }

  //? ============================================================================================== */

  private async getAndValidateAvailableSeats(
    travelId: number,
    seatSelections: { seatId: string }[],
    manager: EntityManager,
  ): Promise<TravelSeat[]> {
    const seatIds = seatSelections.map((s) => s.seatId);

    const seats = await manager
      .createQueryBuilder(TravelSeat, 'seat')
      .setLock('pessimistic_write')
      .where('seat.id IN (:...seatIds)', { seatIds })
      .andWhere('seat.travelId = :travelId', { travelId })
      .andWhere('seat.deletedAt IS NULL')
      .andWhere('seat.status = :available', {
        available: SeatStatus.AVAILABLE,
      })
      .getMany();

    const validSeats = seats.filter((seat) => seat.seatNumber !== '');

    if (validSeats.length !== seatIds.length) {
      const foundIds = validSeats.map((s) => s.id.toString());
      const missingSeats = seatIds.filter((id) => !foundIds.includes(id));
      throw new BadRequestException(
        `Some seats are unavailable or already sold: ${missingSeats.join(', ')}`,
      );
    }

    return seats;
  }

  //? ============================================================================================== */

  private async calculateAndUpdateSeatPrices(
    seats: TravelSeat[],
    seatSelections: { seatId: string; price?: string }[],
    travel: Travel,
    manager: EntityManager,
    billing?: BillingDto,
  ): Promise<{ seatsWithPrices: TravelSeat[]; totalPrice: number }> {
    let totalPrice = 0;

    for (const seat of seats) {
      const selection = seatSelections.find(
        (s) => s.seatId.toString() === seat.id.toString(),
      );

      const finalPrice = this.resolveSeatPrice(selection, seat, travel);
      seat.price = finalPrice.toFixed(2);
      seat.status = SeatStatus.RESERVED;
      totalPrice += finalPrice;

      if (billing) {
        seat.passenger = { ci: billing.ci, name: billing.nombre };
      }
    }

    await manager.save(seats);

    return { seatsWithPrices: seats, totalPrice };
  }

  //? ============================================================================================== */

  private getReservationExpiry(): Date {
    const minutes = envs.RESERVATION_EXPIRE_MINUTES || 10;
    const now = new Date();
    return new Date(now.getTime() + minutes * 60 * 1000);
  }

  //? ============================================================================================== */

  //! selection.price solo llega del cajero (el DTO de la app no tiene price y forbidNonWhitelisted lo rechaza)
  private resolveSeatPrice(
    selection: { seatId: string; price?: string } | undefined,
    seat: TravelSeat,
    travel: Travel,
  ): number {
    if (selection?.price && !isNaN(Number(selection.price))) {
      return Number(selection.price);
    }

    if (!travel.price_deck_2) {
      return Number(travel.price_deck_1);
    }

    return seat.deck === 2
      ? Number(travel.price_deck_2 || travel.price_deck_1)
      : Number(travel.price_deck_1);
  }

  //? ============================================================================================== */
  //?                              Confirm_Ticket_QR                                                 */
  //? ============================================================================================== */

  //! no manda el mail: quien llama tiene que llamar a notifyTicketSold DESPUÉS del commit.
  //! Antes se mandaba acá adentro: si la transacción hacía rollback el mail ya había salido, y el
  //! mail leía el ticket antes del commit
  async confirmWithManager(ticket: Ticket, manager: EntityManager) {
    this.applySoldState(ticket);
    await this.resetPenalty(ticket, manager);

    await manager.save(Ticket, ticket);

    return ticket;
  }

  //? ============================================================================================== */

  //! mail de confirmación de compra (fire-and-forget). Llamar después del commit del pago
  notifyTicketSold(ticket: Ticket) {
    if (ticket.type !== TicketType.IN_APP || !ticket.buyer) return;

    this.sendPaymentConfirmationEmail(ticket.id).catch((error) => {
      this.logger.error(
        `Error sending email for ticket ${ticket.id}`,
        error instanceof Error ? error.stack : String(error),
      );
    });
  }

  //? ============================================================================================== */

  private applySoldState(ticket: Ticket) {
    ticket.status = TicketStatus.SOLD;
    ticket.reserve_expiresAt = null;

    for (const seat of ticket.travelSeats) {
      seat.status = SeatStatus.SOLD;
    }
  }

  //? ============================================================================================== */

  private async resetPenalty(
    ticket: Ticket,
    manager: EntityManager,
  ): Promise<void> {
    if (ticket.type === TicketType.IN_APP && ticket.buyer) {
      const penaltyRepository = manager.getRepository(Penalty);

      const penalty = await penaltyRepository.findOne({
        where: { customer: { id: ticket.buyer.id } },
      });

      if (penalty) {
        penalty.failedCount = 0;
        penalty.windowStartedAt = null;
        penalty.blockedUntil = null;
        await penaltyRepository.save(penalty);
      }
    }
  }

  //? ============================================================================================== */

  private async sendPaymentConfirmationEmail(ticketId: number) {
    try {
      const ticket = await this.findTicketForDocument({ id: ticketId });

      if (!ticket) {
        throw new NotFoundException(`Ticket ${ticketId} not found`);
      }

      //! sin comprador con email (venta en oficina o cliente eliminado) no hay a quién enviar
      if (!ticket.buyer?.email) return;

      await this.mailService.sendMail({
        to: ticket.buyer.email,
        ...this.buildTicketDocument(ticket),
      });
    } catch (error) {
      this.logger.error(
        `Error building confirmation email for ticket ${ticketId}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  //? ============================================================================================== */
  //?                                     Ticket_PDF                                                 */
  //? ============================================================================================== */

  //! "Descargar ticket" de la app: el mismo PDF (con QR) que va en el mail. Solo tickets propios y pagados
  async generateTicketPdfForCustomer(ticketId: number, customer: Customer) {
    const ticket = await this.findTicketForDocument({
      id: ticketId,
      buyer: { id: customer.id },
    });

    if (!ticket) throw new NotFoundException('Ticket not found');

    if (ticket.status !== TicketStatus.SOLD) {
      throw new BadRequestException('Only paid tickets can be downloaded');
    }

    const document = this.buildTicketDocument(ticket);
    const pdf = await this.mailService.generateTicketPdf(document);

    return { pdf, fileName: `ticket-${document.ticketNumber}.pdf` };
  }

  //? ============================================================================================== */

  private findTicketForDocument(where: FindOptionsWhere<Ticket>) {
    return this.ticketRepository.findOne({
      where,
      relations: {
        travel: {
          route: {
            officeOrigin: true,
            officeDestination: true,
          },
          bus: { busType: true },
          company: true,
        },
        travelSeats: true,
        buyer: true,
        billing: true,
      },
    });
  }

  //? ============================================================================================== */

  //! requiere las relaciones de findTicketForDocument
  private buildTicketDocument(ticket: Ticket): TicketDocumentDto {
    const travel = ticket.travel;
    const route = travel.route;
    const buyer = ticket.buyer;

    //! fotos del momento de la venta; fallback a relaciones en vivo para tickets viejos
    const billingData = ticket.billingSnapshot ?? ticket.billing;
    const snap = ticket.travelSnapshot;

    const verifyUrl = buildTicketVerifyUrl(ticket.publicToken);
    if (!verifyUrl) {
      this.logger.error(
        `FRONTEND_URL no es una URL completa: el ticket ${ticket.id} sale sin QR`,
      );
    }

    return {
      ticketId: ticket.id,
      ticketNumber: formatTicketNumber(ticket.id),
      ticketDate: this.formatIssueDate(ticket.createdAt),
      totalPrice: Number(ticket.total_price),

      customerName: billingData?.nombre || buyer?.name || 'Cliente',
      customerEmail: buyer?.email ?? '',
      //! el teléfono de la compra; el del perfil solo para tickets de antes de guardarlo
      customerPhone: ticket.contactPhone || buyer?.phone || 'No registrado',
      customerCi: billingData?.ci || buyer?.ci || 'No registrado',

      companyName: snap?.companyName || travel.company?.name || 'Empresa',
      lane: travel.lane?.toString() || 'No asignado',
      saleType: ticket.type === TicketType.IN_APP ? 'Aplicación' : 'Presencial',
      paymentMethod: ticket.payment_type === PaymentType.QR ? 'QR' : 'Efectivo',

      origin: snap?.origin.officeName ?? route.officeOrigin?.name,
      destination:
        snap?.destination.officeName ?? route.officeDestination?.name,
      departureDate: this.formatDateTime(travel.departure_time),
      departureDay: new Date(travel.departure_time).toLocaleDateString(
        'es-BO',
        {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          timeZone: 'America/La_Paz',
        },
      ),
      departureTime: new Date(travel.departure_time).toLocaleTimeString(
        'es-BO',
        {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
          timeZone: 'America/La_Paz',
        },
      ),
      arrivalDate: this.formatDateTime(travel.arrival_time),
      duration: this.calculateDuration(
        travel.departure_time,
        travel.arrival_time,
      ),
      terminalAddress:
        snap?.origin.address ||
        route.officeOrigin?.address ||
        'Terminal Central',
      terminalDestinationAddress:
        snap?.destination.address ||
        route.officeDestination?.address ||
        'Terminal Central',

      verifyUrl,

      passengers: ticket.travelSeats.map((seat) => ({
        name: seat.passenger?.name || 'pasajero',
        ci: seat.passenger?.ci || 'No registrado',
        seat: seat.seatNumber,
        deck: seat.deck?.toString() || '1',
        price: Number(seat.price),
      })),
    };
  }

  //? ============================================================================================== */
  //?                                        FindAll                                                 */
  //? ============================================================================================== */

  //! lo usan el panel (admin/owner) y los cajeros; currentCashier solo lo manda el cajero
  async findAll(
    companyId: number,
    travelId: number,
    filters: TicketForCashierFilterDto,
    currentCashier?: User,
  ) {
    return await this.dataSource.transaction(async (manager) => {
      await this.ticketExpirationService.expireTravelIfNeeded(
        travelId,
        manager,
      );

      const where: FindOptionsWhere<Ticket> = {
        travel: { id: travelId, company: { id: companyId } },
      };
      if (filters.status) where.status = filters.status;

      const tickets = await manager.find(Ticket, {
        where,
        order: { id: 'DESC' },
        relations: {
          travel: {
            company: true,
            route: {
              officeOrigin: { place: true },
              officeDestination: { place: true },
            },
          },
          billing: true,
          travelSeats: true,
          buyer: true,
          canceledBy: true,
          soldBy: true,
        },
      });

      const travelRef = tickets.length > 0 ? tickets[0].travel : null;
      const appAmount = await this.getAppAmount(manager, travelId, travelRef);
      for (const ticket of tickets) {
        ticket.travel.app_amount = appAmount;
      }

      const summary = this.buildCashierSummary(
        tickets,
        appAmount,
        currentCashier,
      );

      return { tickets, ...summary };
    });
  }

  //? ============================================================================================== */
  //?                                        FindOne                                                 */
  //? ============================================================================================== */

  async findOne(companyId: number, ticketId: number, currentCashier?: User) {
    return await this.dataSource.transaction(async (manager) => {
      const ticket = await manager.findOne(Ticket, {
        where: {
          id: ticketId,
          travel: { company: { id: companyId } },
        },
        relations: {
          travel: {
            company: true,
            route: {
              officeOrigin: { place: true },
              officeDestination: { place: true },
            },
          },
          billing: true,
          travelSeats: true,
          buyer: true,
          canceledBy: true,
          soldBy: true,
        },
      });

      if (!ticket) {
        throw new NotFoundException(`Ticket with ID ${ticketId} not found`);
      }

      const appAmount = await this.getAppAmount(
        manager,
        ticket.travel.id,
        ticket.travel,
      );
      ticket.travel.app_amount = appAmount;

      const summary = this.buildCashierSummary(
        [ticket],
        appAmount,
        currentCashier,
      );

      return { ticket, ...summary };
    });
  }

  //? ============================================================================================== */

  private async getAppAmount(
    manager: EntityManager,
    travelId: number,
    travel: Travel | null,
  ): Promise<string> {
    if (!travel) {
      return '0.00';
    }

    if (travel.travel_status === TravelStatus.CLOSED) {
      return travel.app_amount ?? '0.00';
    }

    const result = await manager
      .createQueryBuilder(Ticket, 't')
      .select(
        'COALESCE(SUM(t.qr_amount + t.wallet_amount - t.commission), 0)',
        'total',
      )
      .innerJoin('t.travel', 'travel')
      .where('travel.id = :travelId', { travelId })
      .andWhere('t.status = :ticketStatus', {
        ticketStatus: TicketStatus.SOLD,
      })
      .andWhere('t.type = :type', { type: TicketType.IN_APP })
      .getRawOne<{ total: string }>();

    return Number(result?.total ?? 0).toFixed(2);
  }

  //? ============================================================================================== */

  private buildCashierSummary(
    tickets: Ticket[],
    appAmount: string,
    currentCashier?: User,
  ) {
    const cashierMap = new Map<
      number,
      { cashier: User; cashTotal: number; qrTotal: number }
    >();

    let totalCash = 0;
    let totalQr = 0;

    for (const ticket of tickets) {
      if (ticket.status !== TicketStatus.SOLD) continue;
      if (!ticket.soldBy) continue;

      const cashierId = ticket.soldBy.id;
      if (!cashierMap.has(cashierId)) {
        cashierMap.set(cashierId, {
          cashier: ticket.soldBy,
          cashTotal: 0,
          qrTotal: 0,
        });
      }

      const entry = cashierMap.get(cashierId)!;

      if (ticket.payment_type === PaymentType.CASH) {
        const amount = Number(ticket.total_price);
        entry.cashTotal += amount;
        totalCash += amount;
      } else if (ticket.payment_type === PaymentType.QR) {
        const amount = Number(ticket.qr_amount);
        entry.qrTotal += amount;
        totalQr += amount;
      }
    }

    const cashiers = Array.from(cashierMap.values()).map((entry) => ({
      ...entry.cashier,
      cashTotal: entry.cashTotal.toFixed(2),
      qrTotal: entry.qrTotal.toFixed(2),
    }));

    const totals = {
      totalCash: totalCash.toFixed(2),
      totalQr: (totalQr + Number(appAmount)).toFixed(2),
    };

    if (!currentCashier) return { cashiers, totals };

    const currentEntry = cashierMap.get(currentCashier.id);

    return {
      cashiers,
      currentCashier: {
        cashier: currentEntry?.cashier ?? currentCashier,
        cashTotal: (currentEntry?.cashTotal ?? 0).toFixed(2),
        qrTotal: (currentEntry?.qrTotal ?? 0).toFixed(2),
      },
      totals,
    };
  }

  //? ============================================================================================== */
  //?                               Assign_Passenger                                                 */
  //? ============================================================================================== */

  //! owner: el ticket tiene que ser del customer (app) o de un viaje de la empresa del cajero
  async assignPassengerBase(data: {
    passengers: PassengerSeatBatchDto[];
    ticketId: number;
    customer?: Customer;
    companyId?: number;
  }) {
    if (!data.customer && !data.companyId) {
      throw new ForbiddenException('The ticket owner could not be determined');
    }

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      await this.expireTravelReservations(data.ticketId, queryRunner.manager);

      await this.assignPassengersToSeats(data, queryRunner.manager);

      await queryRunner.commitTransaction();

      return this.buildAssignmentResponse({
        ticketId: data.ticketId,
        passengers: data.passengers,
      });
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  //? ============================================================================================== */

  private async assignPassengersToSeats(
    data: {
      passengers: PassengerSeatBatchDto[];
      ticketId: number;
      customer?: Customer;
      companyId?: number;
    },
    manager: EntityManager,
  ): Promise<void> {
    const { passengers, ticketId, customer, companyId } = data;

    const futureBirthDate = passengers.find((p) =>
      isFutureBirthDate(p.passenger.birthDate),
    );
    if (futureBirthDate) {
      throw new BadRequestException(
        `Birth date of passenger ${futureBirthDate.passenger.ci} cannot be in the future`,
      );
    }

    for (const item of passengers) {
      const seat = await this.findAndValidateEditableSeat(
        item.seatId,
        ticketId,
        manager,
        { customerId: customer?.id, companyId },
      );

      const passenger = await this.passengersService.createBase(
        {
          fullName: item.passenger.name,
          ci: item.passenger.ci,
          birthDate: item.passenger.birthDate,
        },
        manager,
        customer,
      );

      //! la fecha del request (no la del pasajero compartido): es la que se validó para este ticket
      seat.passenger = {
        name: passenger.fullName,
        ci: passenger.ci,
        birthDate: item.passenger.birthDate,
      };

      await manager.save(seat);
    }

    //! se refresca la copia de pasajeros en el ticket (sobrevive a la cancelación)
    const ticket = await manager.findOne(Ticket, {
      where: { id: ticketId },
      relations: { travelSeats: true, travel: true },
    });

    if (!ticket) return;

    //! solo la app (pedido 2026-12-11): en oficina el cajero tiene a los pasajeros enfrente
    if (customer) {
      this.assertHasAdultPassenger(ticket);
    }

    await manager.update(Ticket, ticket.id, {
      seats: buildSeatsSnapshot(ticket.travelSeats),
    });
  }

  //? ============================================================================================== */

  //! se mira el ticket entero (no solo los pasajeros de este request): la app puede asignar en
  //! varias llamadas. La edad se calcula al día de la salida en Bolivia. Un pasajero sin fecha
  //! (cargado antes de este cambio) no cuenta como adulto
  private assertHasAdultPassenger(ticket: Ticket): void {
    const departureDate = toLaPazDate(ticket.travel.departure_time);

    const hasAdult = ticket.travelSeats.some((seat) => {
      const birthDate = seat.passenger?.birthDate;
      return !!birthDate && ageAt(birthDate, departureDate) >= ADULT_AGE;
    });

    if (!hasAdult) {
      throw new AdultPassengerRequiredException();
    }
  }

  //? ============================================================================================== */

  private async findAndValidateEditableSeat(
    seatId: number,
    ticketId: number,
    manager: EntityManager,
    owner: { customerId?: number; companyId?: number },
  ): Promise<TravelSeat> {
    const query = manager
      .createQueryBuilder(TravelSeat, 'seat')
      .innerJoin('seat.ticket', 'ticket')
      .innerJoin('ticket.travel', 'travel')
      .where('seat.id = :seatId', { seatId })
      .andWhere('ticket.id = :ticketId', { ticketId })
      .andWhere('ticket.status = :status', {
        status: TicketStatus.RESERVED,
      });

    if (owner.customerId) {
      query.andWhere('ticket.buyerId = :buyerId', {
        buyerId: owner.customerId,
      });
    }
    if (owner.companyId) {
      query.andWhere('travel.companyId = :companyId', {
        companyId: owner.companyId,
      });
    }

    const seat = await query.getOne();

    if (!seat) {
      throw new BadRequestException(
        `Seat ${seatId} is not editable or does not belong to this ticket`,
      );
    }

    return seat;
  }

  //? ============================================================================================== */

  private buildAssignmentResponse(data: {
    passengers: PassengerSeatBatchDto[];
    ticketId: number;
  }) {
    return {
      message: 'Passengers assigned successfully',
      ticketId: data.ticketId,
      assignedSeats: data.passengers.map((p) => ({
        seatId: p.seatId,
        ci: p.passenger.ci,
      })),
    };
  }

  //? ============================================================================================== */
  //?                                      Functions                                                 */
  //? ============================================================================================== */

  private formatDateTime(date: Date): string {
    if (!date) return 'No especificada';
    return new Date(date).toLocaleString('es-BO', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour12: false,
      timeZone: 'America/La_Paz',
    });
  }

  private formatIssueDate(date: Date): string {
    if (!date) return 'No especificada';
    const d = new Date(date);
    const datePart = d.toLocaleDateString('es-BO', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      timeZone: 'America/La_Paz',
    });
    const timePart = d.toLocaleTimeString('es-BO', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'America/La_Paz',
    });
    return `${datePart} ${timePart}`;
  }

  private calculateDuration(departure: Date, arrival: Date): string {
    if (!departure || !arrival) return 'No especificada';
    const diffMs = new Date(arrival).getTime() - new Date(departure).getTime();
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    const diffMinutes = Math.floor((diffMs % 3600000) / 60000);
    return `${diffHours}h ${diffMinutes}min`;
  }

  //? ============================================================================================== */

  private async expireTravelReservations(
    ticketId: number,
    manager: EntityManager,
  ): Promise<void> {
    const travel = await manager.findOne(Travel, {
      where: { tickets: { id: ticketId } },
      select: { id: true },
    });

    if (travel) {
      await this.ticketExpirationService.expireTravelIfNeeded(
        travel.id,
        manager,
      );
    }
  }
}
