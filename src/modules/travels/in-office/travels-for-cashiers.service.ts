// Nest framework
import {
  Logger,
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

// Librerías externas
import {
  In,
  IsNull,
  DataSource,
  Repository,
  EntityManager,
  FindOptionsWhere,
} from 'typeorm';

// Tipos (interfaces + enums)
import { TravelStatus } from '../enums';
import { SeatStatus } from 'src/common/enums';
import { PaymentType, TicketType } from 'src/modules/tickets/enums';
import { TicketStatus } from '../../tickets/enums/ticket-status.enum';

// DTOs
import { TravelForCashierFilterDto } from '../pagination';
import { AssignStaffDto } from '../dto/assing-staff.dto';

// Entidades
import { Travel } from '../entities/travel.entity';
import { User } from '../../users/entities/user.entity';
import { TravelSeat } from '../entities/travel-seat.entity';
import { Office } from '../../offices/entities/office.entity';
import { Ticket } from '../../tickets/entities/ticket.entity';
import { Owner } from 'src/modules/owners/entities/owner.entity';

// Servicios / helpers
import { handleDBExceptions } from 'src/common/helpers/handleDBExceptions';
import { paginate } from 'src/common/pagination/paginate';
import { StaffService } from '../staff.service';
import { WalletService } from 'src/modules/wallet/wallet.service';
import { CommissionsService } from 'src/modules/commissions/commissions.service';
import { TicketExpirationService } from '../../tickets/ticket-expiration.service';
import {
  amountsFor,
  sumAmounts,
  getSeatStats,
  EMPTY_AMOUNTS,
  departureFilter,
  EMPTY_SEAT_STATS,
  getRealtimeAmounts,
} from '../helpers/travel-stats.helper';

@Injectable()
export class TravelsForCashierService {
  private readonly logger = new Logger(TravelsForCashierService.name);

  constructor(
    @InjectRepository(Travel)
    private readonly travelRepository: Repository<Travel>,

    @InjectRepository(Owner)
    private readonly ownerRepository: Repository<Owner>,

    private readonly ticketExpirationService: TicketExpirationService,

    private readonly walletService: WalletService,

    private readonly staffService: StaffService,

    private readonly commissionsService: CommissionsService,

    private dataSource: DataSource,
  ) {}

  //? ============================================================================================== */
  //?                                        FindAll                                                 */
  //? ============================================================================================== */

  async findAll(
    filters: TravelForCashierFilterDto,
    office: Office,
    cashier: User,
  ) {
    const { destination_placeId, startDate, endDate, status } = filters;

    //! pendientes/rechazados se muestran para que el cajero vea el estado de lo que creó (no se puede vender en ellos)
    const where: FindOptionsWhere<Travel> = {
      travel_status:
        status ??
        In([
          TravelStatus.ACTIVE,
          TravelStatus.CLOSED,
          TravelStatus.PENDING_APPROVAL,
          TravelStatus.REJECTED,
        ]),
      enabled: true,
      route: {
        officeOrigin: { id: office.id },
        //! Destino
        officeDestination: destination_placeId
          ? { place: { id: destination_placeId } }
          : undefined,
      },
      departure_time: departureFilter(startDate, endDate),
    };

    const travels = await paginate(
      this.travelRepository,
      {
        where,
        order: { departure_time: 'ASC' },
        relations: {
          bus: true,
          route: {
            officeOrigin: { place: true },
            officeDestination: { place: true },
          },
        },
      },
      filters,
    );

    await this.expireActiveTravels(travels.data);

    const travelIds = travels.data.map((t) => t.id);
    const manager = this.dataSource.manager;

    //! asientos totales/app/disponibles del viaje entero; qr y cash solo los de este cajero
    const globalStatsMap = await getSeatStats(manager, travelIds);
    const cashierStatsMap = await getSeatStats(manager, travelIds, cashier.id);

    //! montos: siempre en tiempo real (activo o cerrado), qr y cash solo del cajero
    const cashierAmountsMap = await getRealtimeAmounts(
      manager,
      travelIds,
      cashier.id,
    );

    const travelsWithSeats = travels.data.map((travel) => {
      const global = globalStatsMap.get(travel.id) ?? EMPTY_SEAT_STATS;
      const cashierStats = cashierStatsMap.get(travel.id) ?? EMPTY_SEAT_STATS;
      const amounts = cashierAmountsMap.get(travel.id) ?? EMPTY_AMOUNTS;

      return {
        ...travel,
        ...amounts,

        totalBusSeats: global.totalSeats,
        seatsApp: global.seatsApp,

        seatsQr: cashierStats.seatsQr,
        seatsCash: cashierStats.seatsCash,

        seatsAvailable: global.seatsAvailable,
        totalSoldSeats: global.seatsApp + global.seatsQr + global.seatsCash,
      };
    });

    const allTravels = await this.travelRepository.find({
      where,
      select: { id: true },
    });

    const realtimeAllAmounts = await getRealtimeAmounts(
      manager,
      allTravels.map((t) => t.id),
      cashier.id,
    );

    return {
      data: travelsWithSeats,
      meta: travels.meta,
      amounts: sumAmounts(
        allTravels.map((t) => realtimeAllAmounts.get(t.id) ?? EMPTY_AMOUNTS),
      ),
    };
  }

  //? ============================================================================================== */
  //?                               FindAllForOwners                                                 */
  //? ============================================================================================== */

  async findAllForOwners(filters: TravelForCashierFilterDto, cashier: User) {
    const {
      isPaid,
      destination_placeId,
      origin_placeId,
      startDate,
      endDate,
      status,
    } = filters;

    const owner = await this.ownerRepository.findOne({
      where: { users: { id: cashier.id } },
    });

    if (!owner) throw new NotFoundException('Owner not found');

    const where: FindOptionsWhere<Travel> = {
      travel_status:
        status ??
        In([TravelStatus.ACTIVE, TravelStatus.CLOSED, TravelStatus.CANCELLED]),
      enabled: true,
      //! Pagados
      isPaid: isPaid ?? undefined,
      departure_time: departureFilter(startDate, endDate),
    };

    if (origin_placeId || destination_placeId) {
      where.route = {
        //! Origen
        officeOrigin: origin_placeId
          ? { place: { id: origin_placeId } }
          : undefined,
        //! Destino
        officeDestination: destination_placeId
          ? { place: { id: destination_placeId } }
          : undefined,
      };
    }

    //! viajes del dueño fijado en el viaje (aunque el bus haya cambiado de dueño).
    //! la 2da condición cubre viajes previos al backfill de travels.ownerId
    const ownerWhere: FindOptionsWhere<Travel>[] = [
      { ...where, owner: { id: owner.id } },
      { ...where, owner: IsNull(), bus: { owner: { id: owner.id } } },
    ];

    const travels = await paginate(
      this.travelRepository,
      {
        where: ownerWhere,
        order: { departure_time: 'DESC' },
        relations: {
          transaction: true,
          owner: true,
          bus: true,
          route: {
            officeOrigin: { place: true },
            officeDestination: { place: true },
          },
        },
      },
      filters,
    );

    await this.expireActiveTravels(travels.data);

    const manager = this.dataSource.manager;
    const statsMap = await getSeatStats(
      manager,
      travels.data.map((t) => t.id),
    );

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

    //! mismo filtro de dueño que la paginación: sin él los totales sumaban viajes de todos los owners
    const allTravels = await this.travelRepository.find({
      where: ownerWhere,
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

    return {
      data: travelsWithSeats,
      meta: travels.meta,
      amounts: sumAmounts(
        allTravels.map((t) =>
          amountsFor(t, realtimeAllAmounts, TravelStatus.CLOSED),
        ),
      ),
    };
  }

  //? ============================================================================================== */
  //?                                        FindOne                                                 */
  //? ============================================================================================== */

  async findOne(travelId: number, office: Office, cashier: User) {
    return await this.dataSource.transaction(async (manager) => {
      await this.ticketExpirationService.expireTravelIfNeeded(
        travelId,
        manager,
      );

      const travel = await manager.findOne(Travel, {
        where: {
          id: travelId,
          route: { officeOrigin: { id: office.id } },
          enabled: true,
        },
        relations: {
          bus: true,
          route: { officeOrigin: true, officeDestination: true },
          travelSeats: true,
        },
      });

      if (!travel) throw new NotFoundException('Travel not found');

      const global =
        (await getSeatStats(manager, [travel.id])).get(travel.id) ??
        EMPTY_SEAT_STATS;

      const cashierStats =
        (await getSeatStats(manager, [travel.id], cashier.id)).get(travel.id) ??
        EMPTY_SEAT_STATS;

      const amounts =
        (await getRealtimeAmounts(manager, [travel.id], cashier.id)).get(
          travel.id,
        ) ?? EMPTY_AMOUNTS;

      return {
        ...travel,
        ...amounts,
        totalBusSeats: global.totalSeats,
        seatsApp: global.seatsApp,
        seatsQr: cashierStats.seatsQr,
        seatsCash: cashierStats.seatsCash,
        seatsAvailable: global.seatsAvailable,
        totalSoldSeats: global.seatsApp + global.seatsQr + global.seatsCash,
      };
    });
  }

  //? ============================================================================================== */
  //?                           Get_Seats_Available                                                  */
  //? ============================================================================================== */

  //! solo viajes de la empresa del cajero (antes mostraba el mapa de asientos de cualquier viaje)
  async getSeatsAvailable(travelId: number, office: Office) {
    return await this.dataSource.transaction(async (manager) => {
      const travel = await manager.findOne(Travel, {
        where: { id: travelId, company: { id: office.company.id } },
        select: { id: true },
      });

      if (!travel) throw new NotFoundException('Travel not found');

      await this.ticketExpirationService.expireTravelIfNeeded(
        travelId,
        manager,
      );

      return await manager
        .createQueryBuilder(TravelSeat, 'seat')
        .where('seat.travelId = :travelId', { travelId })
        .andWhere(`seat.status = :available OR seat.status = :reserved`, {
          available: SeatStatus.AVAILABLE,
          reserved: SeatStatus.RESERVED,
        })
        .getMany();
    });
  }

  //? ============================================================================================== */
  //?                                   AssignStaff                                                  */
  //? ============================================================================================== */

  async assignStaff(travelId: number, dto: AssignStaffDto, office: Office) {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const manager = queryRunner.manager;

      // 1. Verificar que el travel existe y está activo
      const travel = await manager.findOne(Travel, {
        where: {
          id: travelId,
          route: { officeOrigin: { id: office.id } },
          travel_status: TravelStatus.ACTIVE,
        },
      });

      if (!travel) {
        throw new NotFoundException('Active travel not found');
      }

      // 2. Procesar drivers (mínimo 1)
      if (!dto.drivers || dto.drivers.length === 0) {
        throw new BadRequestException('At least one driver is required');
      }

      const driversSnapshot: NonNullable<Travel['drivers']> = [];

      for (const driverDto of dto.drivers) {
        const staff = await this.staffService.createOrFind(
          driverDto,
          office.company,
          manager,
        );
        driversSnapshot.push({
          name: staff.name,
          ci: staff.ci,
          phone: staff.phone,
        });
      }

      // 3. Procesar assistants (opcional)
      const assistantsSnapshot: NonNullable<Travel['assistants']> = [];
      for (const assistantDto of dto.assistants ?? []) {
        const staff = await this.staffService.createOrFind(
          assistantDto,
          office.company,
          manager,
        );
        assistantsSnapshot.push({
          name: staff.name,
          ci: staff.ci,
          phone: staff.phone,
        });
      }

      // 4. Guardar snapshots en el travel
      travel.drivers = driversSnapshot;
      travel.assistants = assistantsSnapshot;

      await manager.save(travel);
      await queryRunner.commitTransaction();

      return {
        message: 'Staff assigned successfully',
        travelId: travel.id,
        drivers: driversSnapshot,
        assistants: assistantsSnapshot,
      };
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  //? ============================================================================================== */
  //?                                        Closed                                                  */
  //? ============================================================================================== */

  async close(travelId: number, office: Office, cashier: User) {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const manager = queryRunner.manager;

      // --------------------------------------------
      // 1. BLOQUEAR viaje (SIN joins) y sus tickets
      // --------------------------------------------

      //! solo viajes de la empresa del cajero: antes se buscaba solo por id y cualquier cajero
      //! podía cerrar el viaje de otra empresa
      const lockedTravel = await manager
        .createQueryBuilder(Travel, 'travel')
        .setLock('pessimistic_write')
        .where('travel.id = :id', { id: travelId })
        .andWhere('travel.companyId = :companyId', {
          companyId: office.company.id,
        })
        .andWhere('travel.travel_status = :status', {
          status: TravelStatus.ACTIVE,
        })
        .getOne();

      if (!lockedTravel) {
        throw new NotFoundException('Active travel not found');
      }

      await this.lockTravelTickets(travelId, manager);

      await this.ticketExpirationService.expireTravelIfNeeded(
        travelId,
        manager,
      );

      // --------------------------------------------
      // 2. Cargar relaciones (SIN LOCK)
      // --------------------------------------------

      const travel = await manager.findOne(Travel, {
        where: { id: lockedTravel.id },
        relations: {
          tickets: {
            travelSeats: true,
            buyer: true,
          },
          travelSeats: true,
          company: true,
        },
      });

      if (!travel) {
        throw new NotFoundException('Travel not found');
      }

      //! verificar que tenga choferes asignados antes de cerrar
      if (!travel.drivers || travel.drivers.length === 0) {
        throw new BadRequestException(
          'Cannot close travel: No drivers assigned. Please assign at least one driver before closing.',
        );
      }

      // --------------------------------------------
      // 3. CALCULAR MONTOS
      // --------------------------------------------
      let total = 0; // Suma de total_price de tickets SOLD
      let total_commission = 0; // Suma de commission de tickets SOLD de la app

      let cash_amount = 0; // Suma de tickets SOLD con payment_type = CASH
      let qr_amount = 0; // Suma de qr_amount de tickets SOLD de oficina con QR
      let app_amount = 0;

      let tickets_app_count = 0;
      let tickets_office_count = 0;

      for (const ticket of travel.tickets) {
        if (ticket.status === TicketStatus.SOLD) {
          const price = Number(ticket.total_price);
          const commission = Number(ticket.commission);

          total += price;

          if (ticket.type === TicketType.IN_APP) {
            tickets_app_count++;

            app_amount +=
              Number(ticket.qr_amount) +
              Number(ticket.wallet_amount) -
              commission;

            total_commission += commission;
          } else if (ticket.type === TicketType.IN_OFFICE) {
            tickets_office_count++;

            if (ticket.payment_type === PaymentType.QR) {
              qr_amount += Number(ticket.qr_amount);
            } else if (ticket.payment_type === PaymentType.CASH) {
              cash_amount += price;
            }
          }
        }
      }

      // net_to_company = lo que se pagó con QR y la app (app_amount ya es neto)
      const net_to_company = qr_amount + app_amount;

      // --------------------------------------------
      // 4. GUARDAR MONTOS EN EL TRAVEL
      // --------------------------------------------

      travel.total = total.toFixed(2);

      travel.cash_amount = cash_amount.toFixed(2);
      travel.qr_amount = qr_amount.toFixed(2);

      travel.app_amount = app_amount.toFixed(2);

      travel.total_commission = total_commission.toFixed(2);
      travel.net_to_company = net_to_company.toFixed(2);

      travel.tickets_app_count = tickets_app_count;
      travel.tickets_office_count = tickets_office_count;
      travel.tickets_count = tickets_app_count + tickets_office_count;

      //! tarifa vigente al cerrar: la comisión se genera después con este valor
      travel.commission_company_rate = travel.company.commission_company;

      // --------------------------------------------
      // 5. CERRAR VIAJE
      // --------------------------------------------

      travel.travel_status = TravelStatus.CLOSED;
      travel.closedAt = new Date();
      travel.closedBy = cashier;

      if (net_to_company <= 0) {
        travel.isPaid = true;
      }

      const now = new Date();

      // --------------------------------------------
      // 6. PROCESAR TICKETS (RESERVED / PENDING_PAYMENT)
      // --------------------------------------------

      for (const ticket of travel.tickets) {
        if (ticket.status === TicketStatus.RESERVED) {
          if (ticket.reserve_expiresAt && ticket.reserve_expiresAt < now) {
            ticket.status = TicketStatus.EXPIRED;
          } else {
            ticket.status = TicketStatus.CANCELLED_FOR_CLOSE;
          }
          ticket.reserve_expiresAt = null;
        } else if (ticket.status === TicketStatus.PENDING_PAYMENT) {
          //! QR generado y sin pagar: la parte de wallet ya se había debitado. Antes no se
          //! devolvía y el cliente la perdía (si después paga el QR, el callback devuelve ese
          //! monto como pago tardío)
          await this.restoreWalletOnClose(ticket, manager);

          ticket.status = TicketStatus.CANCELLED_FOR_CLOSE;
          ticket.reserve_expiresAt = null;
        }
      }

      // --------------------------------------------
      // 7. PROCESAR ASIENTOS
      // --------------------------------------------
      for (const seat of travel.travelSeats) {
        if (seat.status !== SeatStatus.SOLD) {
          seat.status = SeatStatus.UNSOLD;
          seat.price = '0';
          seat.ticket = null;
        }
      }

      // --------------------------------------------
      // 8. PERSISTIR CAMBIOS
      // --------------------------------------------

      await manager.save(travel);
      await manager.save(travel.tickets);
      await manager.save(travel.travelSeats);

      await queryRunner.commitTransaction();

      //! la comisión se genera al cerrar (antes solo con el botón del super-admin). Después del
      //! commit y sin cortar el cierre: si falla, queda el botón "Generar comisiones" como respaldo
      await this.generateCommission(travel.id);

      return {
        message: 'Travel closed successfully',
        travel,
      };
    } catch (error) {
      await queryRunner.rollbackTransaction();
      handleDBExceptions(error);
    } finally {
      await queryRunner.release();
    }
  }

  //? ============================================================================================== */

  private async generateCommission(travelId: number) {
    try {
      await this.commissionsService.generateForTravel(travelId);
    } catch (error) {
      this.logger.error(
        `Commission generation failed for closed travel ${travelId}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  //? ============================================================================================== */

  private async restoreWalletOnClose(ticket: Ticket, manager: EntityManager) {
    const buyer =
      ticket.type === TicketType.IN_APP &&
      ticket.buyer &&
      !ticket.buyer.accountDeletedAt
        ? ticket.buyer
        : null;

    if (!buyer || Number(ticket.wallet_amount) <= 0) return;

    await this.walletService.restoreCreditsFromExpiredTicket(
      ticket,
      buyer,
      manager,
      'travel_closed',
    );
  }

  //? ============================================================================================== */
  //?                                       Helpers                                                  */
  //? ============================================================================================== */

  //! lock de todos los tickets del viaje (sin joins) antes de leerlos: si el banco confirma un pago
  //! justo mientras se cierra, el callback (que bloquea el ticket) espera, o el cierre lo ve SOLD.
  //! Antes el cierre podía pisar un ticket recién pagado con CANCELLED_FOR_CLOSE
  private async lockTravelTickets(travelId: number, manager: EntityManager) {
    await manager
      .createQueryBuilder(Ticket, 'ticket')
      .setLock('pessimistic_write')
      .select('ticket.id')
      .where('ticket.travelId = :travelId', { travelId })
      .getMany();
  }

  //? ============================================================================================== */

  //! las reservas vencidas se liberan al leer: solo los viajes activos de la página
  //! (antes, el listado del cajero no las liberaba y las mostraba como asientos ocupados)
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
}
