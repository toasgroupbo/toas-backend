import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, DataSource, Repository, FindOptionsWhere } from 'typeorm';

import { TravelStatus } from '../enums/travel-status.enum';

import { TravelInAppFilterDto, TravelInAppSearchDto } from '../pagination';

import { paginate } from 'src/common/pagination/paginate';

import { TicketExpirationService } from '../../tickets/ticket-expiration.service';

import { Travel } from '../entities/travel.entity';

@Injectable()
export class TravelsInAppService {
  constructor(
    @InjectRepository(Travel)
    private readonly travelRepository: Repository<Travel>,

    private readonly ticketExpirationService: TicketExpirationService,

    private readonly dataSource: DataSource,
  ) {}

  //? ============================================================================================== */
  //?                                       FindAll                                                  */
  //? ============================================================================================== */

  async findAll(filters: TravelInAppFilterDto) {
    const { destination_placeId, origin_placeId, departure_time } = filters;

    const where: FindOptionsWhere<Travel> = {
      enabled: true,
      route: {
        officeOrigin: { place: { id: origin_placeId } },
        officeDestination: { place: { id: destination_placeId } },
      },
    };

    // --------------------------------------------
    // 1. Filtros
    // --------------------------------------------

    if (departure_time) {
      const start = new Date(`${departure_time}T00:00:00-04:00`);
      const end = new Date(`${departure_time}T23:59:59.999-04:00`);
      where.departure_time = Between(start, end);
    }

    // --------------------------------------------
    // 2. Paginación y relaciones
    // --------------------------------------------

    const travels = await this.travelRepository.find({
      where: { ...where, travel_status: TravelStatus.ACTIVE },
      relations: {
        bus: { busType: true, company: true },
        route: {
          officeOrigin: { place: true },
          officeDestination: { place: true },
        },
      },
    });

    const now = new Date();

    return travels
      .filter((travel) => now < new Date(travel.departure_time))
      .map((travel) => this.toPublicTravel(travel));
  }

  //? ============================================================================================== */
  //?                           FindAllFindNextWeek                                                  */
  //? ============================================================================================== */

  async findNextWeek(filters: TravelInAppFilterDto) {
    const { destination_placeId, origin_placeId, departure_time } = filters;

    const where: FindOptionsWhere<Travel> = {
      enabled: true,
      travel_status: TravelStatus.ACTIVE,
      route: {
        officeOrigin: { place: { id: origin_placeId } },
        officeDestination: { place: { id: destination_placeId } },
      },
    };

    // --------------------------------------------
    // RANGO: desde fecha enviada hasta +7 días
    // --------------------------------------------
    let start = new Date();

    if (departure_time) {
      start = new Date(`${departure_time}T00:00:00-04:00`);
    }

    const end = new Date(start);
    end.setDate(end.getDate() + 7);

    where.departure_time = Between(start, end);

    const travels = await this.travelRepository.find({
      where,
      relations: {
        bus: { busType: true, company: true },
        route: {
          officeOrigin: { place: true },
          officeDestination: { place: true },
        },
      },
      order: {
        departure_time: 'ASC',
      },
    });

    const now = new Date();

    return travels
      .filter((travel) => now < new Date(travel.departure_time))
      .map((travel) => ({
        date: travel.departure_time,
        price_deck_1: travel.price_deck_1,
      }));
  }

  //? ============================================================================================== */
  //?                                        Search                                                  */
  //? ============================================================================================== */

  //! solo el día elegido (sin fecha: hoy), sin los viajes que ya salieron, ordenado por salida y
  //! paginado (la app carga de a 10). Si ese día no hay nada, vuelve vacío: no salta al día siguiente
  async search(filters: TravelInAppSearchDto) {
    const { origin_placeId, destination_placeId, departure_time, page, limit } =
      filters;

    const now = new Date();

    //! solo la parte de fecha: IsDateString también deja pasar "2026-12-20T10:00:00Z".
    //! Sin fecha se usa el día de hoy en Bolivia (UTC-4 fijo, sin horario de verano)
    const day =
      departure_time?.slice(0, 10) ??
      new Date(now.getTime() - 4 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const dayStart = new Date(`${day}T00:00:00-04:00`);
    const dayEnd = new Date(`${day}T23:59:59.999-04:00`);

    //! si el día es hoy arranca desde ahora; si es un día pasado, from > dayEnd y vuelve vacío
    const from = dayStart > now ? dayStart : now;

    const result = await paginate(
      this.travelRepository,
      {
        where: {
          enabled: true,
          travel_status: TravelStatus.ACTIVE,
          departure_time: Between(from, dayEnd),
          route: {
            officeOrigin: { place: { id: origin_placeId } },
            officeDestination: { place: { id: destination_placeId } },
          },
        },
        relations: {
          bus: { busType: true, company: true },
          route: {
            officeOrigin: { place: true },
            officeDestination: { place: true },
          },
        },
        //! id de desempate: con dos salidas a la misma hora, el orden entre páginas no se mezcla
        order: { departure_time: 'ASC', id: 'ASC' },
      },
      { page, limit },
    );

    return {
      ...result,
      data: result.data.map((travel) => this.toPublicTravel(travel)),
    };
  }

  //? ============================================================================================== */
  //?                                       FindOne                                                  */
  //? ============================================================================================== */

  async findOne(travelId: number) {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      await this.ticketExpirationService.expireTravelIfNeeded(
        travelId,
        queryRunner.manager,
      );

      const travel = await queryRunner.manager.findOne(Travel, {
        where: { id: travelId, enabled: true },
        relations: {
          bus: { busType: true, company: true },
          route: {
            officeOrigin: { place: true },
            officeDestination: { place: true },
          },
          travelSeats: true,
        },
        select: {
          travelSeats: {
            id: true,
            row: true,
            column: true,
            deck: true,
            price: true,
            seatNumber: true,
            type: true,
            status: true,
          },
        },
      });

      await queryRunner.commitTransaction();
      return travel ? this.toPublicTravel(travel) : travel;
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  //? ============================================================================================== */
  //?                                       Helpers                                                  */
  //? ============================================================================================== */

  //! lo ven clientes e invitados: se sacan los montos internos del viaje (recaudación por medio de
  //! pago, comisiones, neto de la empresa), el pago al dueño, la aprobación y la comisión fija que
  //! la empresa le paga a Tranet. Antes llegaba la fila entera
  private toPublicTravel(travel: Travel) {
    const {
      total,
      total_commission,
      net_to_company,
      cash_amount,
      qr_amount,
      app_amount,
      tickets_app_count,
      tickets_office_count,
      tickets_count,
      commission_company_rate,
      isPaid,
      paidAt,
      reviewedAt,
      rejection_reason,
      bus,
      ...publicTravel
    } = travel;

    if (!bus?.company) return { ...publicTravel, bus };

    const { commission_company, ...company } = bus.company;
    return { ...publicTravel, bus: { ...bus, company } };
  }
}
