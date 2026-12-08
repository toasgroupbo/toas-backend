// Nest framework
import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

// Librerías externas
import {
  In,
  LessThan,
  MoreThan,
  DataSource,
  Repository,
  EntityManager,
  FindOptionsWhere,
} from 'typeorm';
import * as bcrypt from 'bcrypt';

// Tipos (interfaces + enums)
import { TravelStatus } from './enums';
import { SeatStatus } from 'src/common/enums';
import { TicketStatus, TicketType } from '../tickets/enums';

// DTOs
import {
  CancelTravelDto,
  CreateTravelDto,
  RejectTravelDto,
  TravelApprovalSettingDto,
} from './dto';
import { TravelPaginationDto } from './pagination/travel-pagination.dto';

// Entidades
import { Travel } from './entities/travel.entity';
import { Bus } from '../buses/entities/bus.entity';
import { User } from '../users/entities/user.entity';
import { Office } from '../offices/entities/office.entity';
import { Route } from '../routes/entities/route.entity';
import { Ticket } from '../tickets/entities/ticket.entity';
import { Company } from '../companies/entities/company.entity';

// Servicios / helpers
import { handleDBExceptions } from 'src/common/helpers/handleDBExceptions';
import { paginate } from 'src/common/pagination/paginate';
import { InvalidPasswordException } from 'src/auth/exceptions/invalid-password.exception';
import { UsersService } from '../users/users.service';
import { WalletService } from '../wallet/wallet.service';
import { TicketExpirationService } from '../tickets/ticket-expiration.service';
import {
  amountsFor,
  sumAmounts,
  getSeatStats,
  departureFilter,
  EMPTY_SEAT_STATS,
  getRealtimeAmounts,
} from './helpers/travel-stats.helper';

@Injectable()
export class TravelsService {
  constructor(
    @InjectRepository(Travel)
    private readonly travelRepository: Repository<Travel>,

    private readonly ticketExpirationService: TicketExpirationService,

    private readonly userService: UsersService,

    private readonly walletService: WalletService,

    private dataSource: DataSource,
  ) {}

  //? ============================================================================================== */
  //?                                        Create                                                  */
  //? ============================================================================================== */

  async create(
    createTravelDto: CreateTravelDto,
    office: Office,
    cashier: User,
  ) {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const { busId, routeId, ...data } = createTravelDto;

      // --------------------------------------------
      // 1. Obtener el Bus con tipo y su layout
      // --------------------------------------------

      //! cualquier ruta de la empresa del cajero (antes aceptaba rutas de otras empresas). El viaje lo
      //! manejan después los cajeros de la oficina de origen de la ruta
      const route = await queryRunner.manager.findOne(Route, {
        where: {
          id: routeId,
          enabled: true,
          officeOrigin: { company: { id: office.company.id } },
        },
      });
      if (!route) throw new NotFoundException('Route not found or disabled');

      const bus = await queryRunner.manager.findOne(Bus, {
        where: { id: busId, company: { id: office.company.id }, enabled: true },
        relations: { busType: true, company: true, owner: true },
      });
      if (!bus) throw new NotFoundException('Bus not found or disabled');

      // --------------------------------------------
      // 2. Validar que bus no tenga viajes solapados
      // --------------------------------------------

      const { departure_time, arrival_time } = data;

      //! con llegada <= salida el chequeo de solape no detecta nada y el viaje tampoco bloquearía al bus
      if (arrival_time <= departure_time) {
        throw new BadRequestException(
          'The arrival time must be after the departure time',
        );
      }

      //! bloquea el bus (SIN joins) para que dos requests simultáneos no pasen el chequeo a la vez
      await queryRunner.manager
        .createQueryBuilder(Bus, 'bus')
        .setLock('pessimistic_write')
        .where('bus.id = :id', { id: bus.id })
        .getOne();

      //! los pendientes de aprobación también ocupan el bus, y los cerrados lo ocupan hasta su llegada
      const overlappingTravel = await queryRunner.manager.findOne(Travel, {
        where: {
          bus: { id: bus.id },
          travel_status: In([
            TravelStatus.ACTIVE,
            TravelStatus.PENDING_APPROVAL,
            TravelStatus.CLOSED,
          ]),
          departure_time: LessThan(arrival_time),
          arrival_time: MoreThan(departure_time),
        },
      });

      if (overlappingTravel) {
        throw new ConflictException(
          'The bus already has a travel scheduled that overlaps with the selected departure or arrival time',
        );
      }
      // --------------------------------------------
      // 3. Generar seats segun maquetacion
      // --------------------------------------------

      const travelSeats = bus.busType.decks.flatMap((deck) =>
        deck.seats.map((seat) => ({
          ...seat,
          deck: deck.deck,
          deckType: deck.deckType,
        })),
      );

      // --------------------------------------------
      // 4. Creacion del Travel
      // --------------------------------------------

      //! si la empresa exige aprobación, el viaje no se puede vender hasta que el admin lo apruebe
      const company = await queryRunner.manager.findOne(Company, {
        where: { id: office.company.id },
        select: { id: true, require_travel_approval: true },
      });

      const newTravel = queryRunner.manager.create(Travel, {
        ...data,
        travel_status: company?.require_travel_approval
          ? TravelStatus.PENDING_APPROVAL
          : TravelStatus.ACTIVE,
        route: { id: routeId },
        bus: bus,
        owner: bus.owner, //! se fija el dueño al crear: no cambia si el bus se vende después
        travelSeats,
        createdBy: { id: cashier.id },
        company: office.company,
      });
      const travelCreated = await queryRunner.manager.save(newTravel);

      await queryRunner.commitTransaction();
      return travelCreated;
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

  async findAll(pagination: TravelPaginationDto, companyId: number) {
    const { status, endDate, startDate, origin_placeId, destination_placeId } =
      pagination;

    const where: FindOptionsWhere<Travel> = {
      company: { id: companyId },
      enabled: true,
      //! status
      travel_status: status,
      departure_time: departureFilter(startDate, endDate),
    };

    if (origin_placeId || destination_placeId) {
      where.route = {
        //! origen
        officeOrigin: origin_placeId
          ? { place: { id: origin_placeId } }
          : undefined,
        //! Destino
        officeDestination: destination_placeId
          ? { place: { id: destination_placeId } }
          : undefined,
      };
    }

    const travels = await paginate(
      this.travelRepository,
      {
        where,
        order: { id: 'DESC' },
        relations: {
          bus: true,
          route: { officeOrigin: true, officeDestination: true },
          createdBy: true,
          reviewedBy: true,
        },
      },
      pagination,
    );

    //! las reservas vencidas se liberan solo en los viajes activos de la página. Antes se
    //! recorrían TODOS los viajes de la BD (una query por viaje) en cada listado
    await this.expireActiveTravels(travels.data);

    const manager = this.dataSource.manager;
    const statsMap = await getSeatStats(
      manager,
      travels.data.map((t) => t.id),
    );

    // Montos en tiempo real para viajes de la página que no estén cerrados
    const realtimeAmountsMap = await getRealtimeAmounts(
      manager,
      travels.data
        .filter((t) => t.travel_status !== TravelStatus.CLOSED)
        .map((t) => t.id),
    );

    const travelsWithSeats = travels.data.map((travel) => {
      const stats = statsMap.get(travel.id) ?? EMPTY_SEAT_STATS;

      return {
        ...travel,
        ...amountsFor(travel, realtimeAmountsMap, TravelStatus.CLOSED),
        totalBusSeats: stats.totalSeats,
        seatsApp: stats.seatsApp,
        seatsQr: stats.seatsQr,
        seatsCash: stats.seatsCash,
        seatsAvailable: stats.seatsAvailable,
        totalSoldSeats: stats.seatsApp + stats.seatsQr + stats.seatsCash,
      };
    });

    // Totales sobre todos los viajes del filtro
    const allTravels = await this.travelRepository.find({
      where,
      select: {
        id: true,
        travel_status: true,
        cash_amount: true,
        qr_amount: true,
        app_amount: true,
      },
    });

    const realtimeAllAmounts = await getRealtimeAmounts(
      manager,
      allTravels
        .filter((t) => t.travel_status !== TravelStatus.CLOSED)
        .map((t) => t.id),
    );

    //! el listado del admin no devuelve `total` (contrato)
    const { cash, qr, app } = sumAmounts(
      allTravels.map((t) =>
        amountsFor(t, realtimeAllAmounts, TravelStatus.CLOSED),
      ),
    );

    return {
      data: travelsWithSeats,
      meta: travels.meta,
      amounts: { cash, qr, app },
    };
  }

  //? ============================================================================================== */

  private async expireActiveTravels(travels: Travel[]) {
    const activeIds = travels
      .filter((t) => t.travel_status === TravelStatus.ACTIVE)
      .map((t) => t.id);

    if (!activeIds.length) return;

    await this.dataSource.transaction(async (manager) => {
      for (const id of activeIds) {
        await this.ticketExpirationService.expireTravelIfNeeded(id, manager);
      }
    });
  }

  //? ============================================================================================== */
  //?                                        FindOne                                                 */
  //? ============================================================================================== */

  async findOne(id: number, companyId: number) {
    return await this.dataSource.transaction(async (manager) => {
      await this.ticketExpirationService.expireTravelIfNeeded(id, manager);

      const travel = await manager.findOne(Travel, {
        where: { id, company: { id: companyId }, enabled: true },
        relations: {
          company: true,
          bus: true,
          route: { officeOrigin: true, officeDestination: true },
          travelSeats: true,
          createdBy: true,
          reviewedBy: true,
        },
      });

      if (!travel) throw new NotFoundException('Travel not found');

      return travel;
    });
  }

  //? ============================================================================================== */
  //?                                        Cancel                                                  */
  //? ============================================================================================== */

  async cancel(
    id: number,
    office: Office,
    dto: CancelTravelDto,
    cashier: User,
  ) {
    const { password } = dto;

    //! findOneByEmail trae el hash y responde 404 si el cajero no existe (no puede pasar: es el logueado)
    const user = await this.userService.findOneByEmail(cashier.email);

    //! mismo error que las demás confirmaciones con contraseña (400 INVALID_PASSWORD, no cierra la
    //! sesión). Antes: 400 "Contraseña Incorrecto"
    if (!(await bcrypt.compare(password, user.password))) {
      throw new InvalidPasswordException();
    }

    return await this.dataSource.transaction(async (manager) => {
      //! lock del viaje (las compras lo toman FOR SHARE y esperan) y de sus tickets (un pago que
      //! llega justo ahora espera, o se ve ya SOLD y se le devuelve). Antes la cancelación podía
      //! pisar un ticket recién pagado. Empresa del viaje, como el resto del módulo (antes se
      //! buscaba por la empresa de la oficina de origen)
      const lockedTravel = await manager
        .createQueryBuilder(Travel, 'travel')
        .setLock('pessimistic_write')
        .where('travel.id = :id', { id })
        .andWhere('travel.companyId = :companyId', {
          companyId: office.company.id,
        })
        .getOne();

      if (!lockedTravel) {
        throw new NotFoundException('Travel not found');
      }

      await manager
        .createQueryBuilder(Ticket, 'ticket')
        .setLock('pessimistic_write')
        .select('ticket.id')
        .where('ticket.travelId = :id', { id })
        .getMany();

      //! Expirar viaje si corresponde
      await this.ticketExpirationService.expireTravelIfNeeded(id, manager);

      //! Buscar viaje con tickets + buyers
      const travel = await manager.findOne(Travel, {
        where: { id },
        relations: {
          tickets: {
            buyer: true,
            travelSeats: true,
          },
        },
      });

      if (!travel) {
        throw new NotFoundException('Travel not found');
      }

      if (travel.travel_status !== TravelStatus.ACTIVE) {
        throw new BadRequestException('The Travel is not active');
      }

      let cancelledTickets = 0;
      let refundedTickets = 0;

      //! Recorrer todos los tickets del viaje
      for (const ticket of travel.tickets) {
        //! Solo tickets cancelables
        if (
          ![
            TicketStatus.SOLD,
            TicketStatus.RESERVED,
            TicketStatus.PENDING_PAYMENT,
          ].includes(ticket.status)
        ) {
          continue;
        }

        //! ===============================
        //! Tickets comprados desde APP
        //! ===============================
        if (ticket.type === TicketType.IN_APP) {
          //! cuenta eliminada: no se acredita a una billetera que nadie puede usar.
          //! si reclama, se le devuelve en oficina identificándolo por el CI del ticket
          const buyer =
            ticket.buyer && !ticket.buyer.accountDeletedAt
              ? ticket.buyer
              : null;

          //! Refund wallet sin comisión
          if (ticket.status === TicketStatus.SOLD && buyer) {
            await this.walletService.creditFromTicketCancel(
              ticket,
              buyer,
              false,
              manager,
            );

            refundedTickets++;
          }

          //! Restaurar créditos de wallet para tickets PENDING_PAYMENT (QR no pagado)
          if (
            ticket.status === TicketStatus.PENDING_PAYMENT &&
            Number(ticket.wallet_amount) > 0 &&
            buyer
          ) {
            await this.walletService.restoreCreditsFromExpiredTicket(
              ticket,
              buyer,
              manager,
              'travel_cancelled',
            );
          }

          //! Lógica equivalente a TicketsInAppService.applyCancelledState()
          ticket.reserve_expiresAt = null;
          ticket.cancelledAt = new Date(); //! antes solo los de oficina guardaban la fecha

          if (
            ticket.status === TicketStatus.RESERVED ||
            ticket.status === TicketStatus.PENDING_PAYMENT
          ) {
            ticket.deletedAt = new Date();
          }

          for (const seat of ticket.travelSeats) {
            seat.status = SeatStatus.AVAILABLE;
            seat.ticket = null;
            seat.price = '0';
            seat.passenger = null;
          }

          ticket.status = TicketStatus.CANCELLED;
        }

        //! ===============================
        //! Tickets vendidos en oficina
        //! ===============================
        else if (ticket.type === TicketType.IN_OFFICE) {
          //! Lógica equivalente a TicketsForCashierService.applyCancelledState()
          const previousStatus = ticket.status;

          ticket.reserve_expiresAt = null;
          ticket.cancelledAt = new Date();
          ticket.canceledBy = cashier;
          ticket.status = TicketStatus.CANCELLED;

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

        await manager.save(Ticket, ticket);

        cancelledTickets++;
      }

      //! Cancelar viaje
      travel.travel_status = TravelStatus.CANCELLED;

      await manager.save(Travel, travel);

      return {
        message: 'Travel canceled successfully',
        travelId: travel.id,
        cancelledTickets,
        refundedTickets,
      };
    });
  }

  //? ============================================================================================== */
  //?                                       Approve                                                  */
  //? ============================================================================================== */

  async approve(id: number, companyId: number, admin: User) {
    return await this.dataSource.transaction(async (manager) => {
      const travel = await this.findPendingForReview(id, companyId, manager);

      if (travel.departure_time <= new Date()) {
        throw new BadRequestException(
          'Cannot approve a travel whose departure time has already passed',
        );
      }

      travel.travel_status = TravelStatus.ACTIVE;
      travel.reviewedAt = new Date();
      travel.reviewedBy = { id: admin.id } as User;
      travel.rejection_reason = null;

      await manager.save(Travel, travel);

      return {
        message: 'Travel approved successfully',
        travelId: travel.id,
        travel_status: travel.travel_status,
      };
    });
  }

  //? ============================================================================================== */
  //?                                        Reject                                                  */
  //? ============================================================================================== */

  async reject(
    id: number,
    companyId: number,
    dto: RejectTravelDto,
    admin: User,
  ) {
    return await this.dataSource.transaction(async (manager) => {
      const travel = await this.findPendingForReview(id, companyId, manager);

      travel.travel_status = TravelStatus.REJECTED;
      travel.reviewedAt = new Date();
      travel.reviewedBy = { id: admin.id } as User;
      travel.rejection_reason = dto.rejection_reason?.trim() || null;

      await manager.save(Travel, travel);

      return {
        message: 'Travel rejected successfully',
        travelId: travel.id,
        travel_status: travel.travel_status,
        rejection_reason: travel.rejection_reason,
      };
    });
  }

  //* ============================================================================================== */

  //! bloquea el viaje para que dos admins no aprueben/rechacen a la vez
  private async findPendingForReview(
    id: number,
    companyId: number,
    manager: EntityManager,
  ) {
    const travel = await manager
      .createQueryBuilder(Travel, 'travel')
      .setLock('pessimistic_write')
      .where('travel.id = :id', { id })
      .andWhere('travel.companyId = :companyId', { companyId })
      .andWhere('travel.enabled = true')
      .getOne();

    if (!travel) throw new NotFoundException('Travel not found');

    if (travel.travel_status !== TravelStatus.PENDING_APPROVAL) {
      throw new BadRequestException(
        `The travel is not pending approval (current status: ${travel.travel_status})`,
      );
    }

    return travel;
  }

  //? ============================================================================================== */
  //?                               Approval_Setting                                                 */
  //? ============================================================================================== */

  async getApprovalSetting(companyId: number) {
    const company = await this.dataSource.manager.findOne(Company, {
      where: { id: companyId },
      select: { id: true, require_travel_approval: true },
    });

    if (!company) throw new NotFoundException('Company not found');

    return { require_travel_approval: company.require_travel_approval };
  }

  async updateApprovalSetting(
    companyId: number,
    dto: TravelApprovalSettingDto,
  ) {
    const result = await this.dataSource.manager.update(
      Company,
      { id: companyId },
      { require_travel_approval: dto.enabled },
    );

    if (!result.affected) throw new NotFoundException('Company not found');

    //! los viajes ya pendientes siguen pendientes aunque se desactive: el admin los aprueba o rechaza
    return { require_travel_approval: dto.enabled };
  }

  //? ============================================================================================== */
  //?                                  Closed_Trips                                                  */
  //? ============================================================================================== */

  /* async closedTravelsReport(
    companyId: number,
    pagination: ReportPaginationDto,
  ) {
    const { startDate, endDate } = pagination;

    const where: any = {
      company: { id: companyId },
      travel_status: TravelStatus.CLOSED,
    };

    // --------------------------------
    // FILTROS DE FECHA (closedAt)
    // --------------------------------

    if (startDate && !endDate) {
      const start = new Date(`${startDate}T00:00:00-04:00`);
      const end = new Date(`${startDate}T23:59:59.999-04:00`);
      where.closedAt = Between(start, end);
    }

    if (startDate && endDate) {
      const from = new Date(`${startDate}T00:00:00-04:00`);
      const to = new Date(`${endDate}T23:59:59.999-04:00`);
      where.closedAt = Between(from, to);
    }

    const travels = await paginate(
      this.travelRepository,
      {
        where: {
          ...where,
        },
        order: { id: 'DESC' },
        relations: {
          closedBy: true,
        },
      },
      pagination,
    );

    return travels;
  } */
}
