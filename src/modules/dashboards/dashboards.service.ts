// Nest framework
import { Injectable, NotFoundException } from '@nestjs/common';

// Librerías externas
import { DataSource, SelectQueryBuilder } from 'typeorm';

// Tipos (interfaces + enums)
import { TravelStatus } from '../travels/enums';

// DTOs
import { DashboardTravelsFilter } from './dto/get-dashboard-travels.dto';

// Entidades
import { Bus } from '../buses/entities/bus.entity';
import { User } from '../users/entities/user.entity';
import { Route } from '../routes/entities/route.entity';
import { Owner } from '../owners/entities/owner.entity';
import { Office } from '../offices/entities/office.entity';
import { Travel } from '../travels/entities/travel.entity';
import { Company } from '../companies/entities/company.entity';
import { CompanyOwner } from '../companies/entities/company-owners.entity';

// Servicios / helpers
import { boliviaDayRange } from 'src/common/helpers/bolivia-date';
import {
  getSeatStats,
  EMPTY_SEAT_STATS,
} from '../travels/helpers/travel-stats.helper';

//! cantidad de viajes del listado del dashboard
const DASHBOARD_TRAVELS_LIMIT = 20;

@Injectable()
export class DashboardsService {
  constructor(private readonly dataSource: DataSource) {}

  //? ============================================================================================== */
  //?                            Dashboard: General                                                  */
  //? ============================================================================================== */

  async getGeneralDashboard(travelsFilter?: DashboardTravelsFilter) {
    const companyRepo = this.dataSource.getRepository(Company);
    const ownerRepo = this.dataSource.getRepository(Owner);
    const busRepo = this.dataSource.getRepository(Bus);
    const officeRepo = this.dataSource.getRepository(Office);
    const routeRepo = this.dataSource.getRepository(Route);
    const userRepo = this.dataSource.getRepository(User);

    const [
      companies,
      owners,
      buses,
      offices,
      routes,
      cashiers,
      deposits,
      travelsToday,
      latestTravels,
    ] = await Promise.all([
      companyRepo.count({ where: { enabled: true } }),
      ownerRepo.count({ where: { enabled: true } }),
      busRepo.count({ where: { enabled: true } }),
      officeRepo.count({ where: { enabled: true } }),
      routeRepo.count({ where: { enabled: true } }),

      userRepo
        .createQueryBuilder('user')
        .where('user.officeId IS NOT NULL')
        .andWhere('user.enabled = true')
        .getCount(),

      this.getPendingDeposits(),
      this.getTravelsToday(),
      this.getLatestTravels(travelsFilter),
    ]);

    return {
      summary: {
        companies,
        owners,
        buses,
        offices,
        routes,
        cashiers,
      },
      travels_today: travelsToday,
      deposits,
      travels: await this.withSeatStats(latestTravels),
    };
  }

  //? ============================================================================================== */
  //?                            Dashboard: Company                                                  */
  //? ============================================================================================== */

  async getCompanyDashboard(
    companyId: number,
    travelsFilter?: DashboardTravelsFilter,
  ) {
    const busRepo = this.dataSource.getRepository(Bus);
    const officeRepo = this.dataSource.getRepository(Office);
    const routeRepo = this.dataSource.getRepository(Route);
    const userRepo = this.dataSource.getRepository(User);
    const ownerCompanyRepo = this.dataSource.getRepository(CompanyOwner);

    // =========================================================
    // VALIDAR EMPRESA
    // =========================================================

    const company = await this.dataSource.getRepository(Company).findOne({
      where: { id: companyId, enabled: true },
    });

    if (!company) {
      throw new NotFoundException('Empresa no encontrada');
    }

    // =========================================================
    // CONTADORES
    // =========================================================

    const [
      owners,
      buses,
      offices,
      routes,
      cashiers,
      deposits,
      travelsToday,
      latestTravels,
    ] = await Promise.all([
      ownerCompanyRepo.count({
        where: { enabled: true, company: { id: companyId } },
      }),

      busRepo.count({
        where: { enabled: true, company: { id: companyId } },
      }),

      officeRepo.count({
        where: { enabled: true, company: { id: companyId } },
      }),

      routeRepo
        .createQueryBuilder('route')
        .leftJoin('route.officeOrigin', 'origin')
        .leftJoin('route.officeDestination', 'destination')
        .select('COUNT(DISTINCT route.id)', 'count')
        .where('route.enabled = true')
        .andWhere(
          '(origin.companyId = :companyId OR destination.companyId = :companyId)',
          { companyId },
        )
        .getRawOne<{ count: string }>(),

      userRepo
        .createQueryBuilder('user')
        .where('user.companyId = :companyId', { companyId })
        .andWhere('user.officeId IS NOT NULL')
        .andWhere('user.enabled = true')
        .getCount(),

      this.getPendingDeposits(companyId),
      this.getTravelsToday(companyId),
      this.getLatestTravels(travelsFilter, companyId),
    ]);

    return {
      company: {
        id: company.id,
        name: company.name,
        logo: company.logo,
      },
      summary: {
        owners,
        buses,
        offices,
        routes: Number(routes?.count ?? 0),
        cashiers,
      },
      travels_today: travelsToday,
      deposits,
      travels: await this.withSeatStats(latestTravels),
    };
  }

  //? ============================================================================================== */
  //?                                      Helpers                                                   */
  //? ============================================================================================== */

  //! viajes habilitados, de una empresa o de todas
  private travelsQuery(alias: string, companyId?: number) {
    const qb = this.dataSource
      .getRepository(Travel)
      .createQueryBuilder(alias)
      .where(`${alias}.enabled = true`);

    if (companyId) {
      qb.andWhere(`${alias}.companyId = :companyId`, { companyId });
    }
    return qb;
  }

  //* ============================================================================================== */

  //! viajes cerrados sin pagar al dueño y el monto total pendiente
  private async getPendingDeposits(companyId?: number) {
    const pending = (qb: SelectQueryBuilder<Travel>) =>
      qb
        .andWhere('travel.isPaid = false')
        .andWhere('travel.travel_status = :status', {
          status: TravelStatus.CLOSED,
        });

    const [pendingDeposits, amount] = await Promise.all([
      pending(this.travelsQuery('travel', companyId)).getCount(),
      pending(this.travelsQuery('travel', companyId))
        .select('COALESCE(SUM(travel.net_to_company), 0)', 'total')
        .getRawOne<{ total: string }>(),
    ]);

    return {
      pendingDeposits,
      amount_pending: Number(amount?.total ?? 0),
    };
  }

  //* ============================================================================================== */

  //! "hoy" es el día de Bolivia (antes el del servidor, UTC: de 20:00 a 24:00 contaba el día siguiente).
  //! actives = todos los activos, sin filtro de fecha; canceled = salida hoy; closed = cerrados hoy
  private async getTravelsToday(companyId?: number) {
    const { start, end } = boliviaDayRange();

    const [actives, canceled, closed] = await Promise.all([
      this.travelsQuery('travel', companyId)
        .andWhere('travel.travel_status = :status', {
          status: TravelStatus.ACTIVE,
        })
        .getCount(),

      this.travelsQuery('travel', companyId)
        .andWhere('travel.travel_status = :status', {
          status: TravelStatus.CANCELLED,
        })
        .andWhere('travel.departure_time BETWEEN :start AND :end', {
          start,
          end,
        })
        .getCount(),

      //! según el momento real de cierre, no la salida
      this.travelsQuery('travel', companyId)
        .andWhere('travel.travel_status = :status', {
          status: TravelStatus.CLOSED,
        })
        .andWhere('travel.closedAt BETWEEN :start AND :end', { start, end })
        .getCount(),
    ]);

    return { actives, canceled, closed, total: actives + canceled + closed };
  }

  //* ============================================================================================== */

  //! activos: últimos creados / cerrados: últimos cerrados. El de empresa trae también los dueños
  private getLatestTravels(
    travelsFilter?: DashboardTravelsFilter,
    companyId?: number,
  ) {
    const isClosedFilter = travelsFilter === DashboardTravelsFilter.CLOSED;

    const qb = this.travelsQuery('travel', companyId)
      .leftJoinAndSelect('travel.company', 'company')
      .leftJoinAndSelect('travel.bus', 'bus')
      .leftJoinAndSelect('travel.route', 'route')
      .leftJoinAndSelect('route.officeOrigin', 'origin')
      .leftJoinAndSelect('route.officeDestination', 'destination')
      .leftJoinAndSelect('origin.place', 'originPlace')
      .leftJoinAndSelect('destination.place', 'destinationPlace');

    if (companyId) {
      qb.leftJoinAndSelect('bus.owner', 'owner')
        //! dueño del viaje (no cambia si se vende el bus)
        .leftJoinAndSelect('travel.owner', 'travelOwner');
    }

    return qb
      .andWhere('travel.travel_status = :status', {
        status: isClosedFilter ? TravelStatus.CLOSED : TravelStatus.ACTIVE,
      })
      .orderBy(isClosedFilter ? 'travel.closedAt' : 'travel.id', 'DESC')
      .take(DASHBOARD_TRAVELS_LIMIT)
      .getMany();
  }

  //* ============================================================================================== */

  //! mismo cálculo que los listados de travels (antes una copia propia que contaba pasillos y espacios
  //! vacíos como asientos). seatsOffice = vendidos en oficina por QR + efectivo
  private async withSeatStats(travels: Travel[]) {
    const statsMap = await getSeatStats(
      this.dataSource.manager,
      travels.map((t) => t.id),
    );

    return travels.map((travel) => {
      const stats = statsMap.get(travel.id) ?? EMPTY_SEAT_STATS;
      const seatsOffice = stats.seatsQr + stats.seatsCash;

      return {
        ...travel,
        totalBusSeats: stats.totalSeats,
        seatsApp: stats.seatsApp,
        seatsOffice,
        seatsAvailable: stats.seatsAvailable,
        totalSoldSeats: stats.seatsApp + seatsOffice,
      };
    });
  }
}
