// Nest framework
import { Logger, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

// Librerías externas
import {
  Between,
  Repository,
  FindOperator,
  LessThanOrEqual,
  MoreThanOrEqual,
  FindOptionsWhere,
  SelectQueryBuilder,
} from 'typeorm';

// Tipos (interfaces + enums)
import { TravelStatus } from '../travels/enums';
import { TicketType, TicketStatus } from '../tickets/enums';

// DTOs
import {
  CommissionPaginationDto,
  CommissionAdminPaginationDto,
  CommissionByCompanyPaginationDto,
} from './pagination/commission.pagination';

// Entidades
import { Commission } from './entities/commission.entity';
import { Travel } from '../travels/entities/travel.entity';
import { Ticket } from '../tickets/entities/ticket.entity';
import { Company } from '../companies/entities/company.entity';

// Servicios / helpers
import { paginateAdvanced } from 'src/common/pagination/paginate-advanced';
import { paginateArray } from 'src/common/pagination/paginate-array';
import { fromCents, toCents } from 'src/common/helpers/money';

interface DepartureBounds {
  from?: Date;
  to?: Date;
}

//! sumas de una empresa (Postgres devuelve SUM/COUNT como texto)
interface CompanyCommissionSums {
  companyId: number;
  commission_app_total: string;
  total_platform: string;
  tickets_app_count: string;
}

@Injectable()
export class CommissionsService {
  private readonly logger = new Logger(CommissionsService.name);

  constructor(
    @InjectRepository(Commission)
    private readonly commissionRepository: Repository<Commission>,

    @InjectRepository(Travel)
    private readonly travelRepository: Repository<Travel>,

    @InjectRepository(Ticket)
    private readonly ticketRepository: Repository<Ticket>,

    @InjectRepository(Company)
    private readonly companyRepository: Repository<Company>,
  ) {}

  //? ============================================================================================== */
  //?                                        Create                                                  */
  //? ============================================================================================== */

  //! genera la comisión de cada viaje cerrado que todavía no tiene. Cada viaje va por separado:
  //! antes, un viaje que fallaba cortaba el proceso y los que seguían quedaban sin comisión.
  //! Desde que el cierre la genera solo (generateForTravel), el botón queda para los viajes
  //! cerrados antes de ese cambio o si la generación automática falló
  async create() {
    const closedTravels = await this.closedTravelsWithoutCommission().getMany();

    let created = 0;
    let skipped = 0;

    for (const travel of closedTravels) {
      if (await this.insertCommission(travel)) {
        created++;
      } else {
        skipped++;
      }
    }

    return { created, skipped };
  }

  //? ============================================================================================== */

  //! la llama el cierre del viaje (travels-for-cashiers) después del commit. Devuelve false si el
  //! viaje no está cerrado, ya tiene comisión o no tiene tarifa
  async generateForTravel(travelId: number): Promise<boolean> {
    const travel = await this.closedTravelsWithoutCommission()
      .andWhere('travel.id = :travelId', { travelId })
      .getOne();

    if (!travel) return false;
    return this.insertCommission(travel);
  }

  //* ============================================================================================== */

  private closedTravelsWithoutCommission() {
    return (
      this.travelRepository
        .createQueryBuilder('travel')
        .leftJoin('travel.commission', 'commission')
        .leftJoinAndSelect('travel.company', 'company')
        //! solo los tickets de la app cancelados: los vendidos ya están sumados en el travel al cerrarlo
        .leftJoinAndSelect(
          'travel.tickets',
          'tickets',
          'tickets.type = :appType AND tickets.status = :cancelled',
          { appType: TicketType.IN_APP, cancelled: TicketStatus.CANCELLED },
        )
        .where('travel.travel_status = :status', {
          status: TravelStatus.CLOSED,
        })
        .andWhere('commission.id IS NULL')
    );
  }

  //* ============================================================================================== */

  //! true si la creó; false si no hay tarifa o si otro pedido la creó al mismo tiempo
  private async insertCommission(travel: Travel): Promise<boolean> {
    //! tarifa guardada al cerrar el viaje. Los viajes cerrados antes de este cambio no la
    //! tienen y usan la tarifa actual de la empresa (comportamiento anterior)
    const rate =
      travel.commission_company_rate ?? travel.company?.commission_company;

    if (rate == null) {
      this.logger.warn(
        `Commission skipped for travel ${travel.id}: no commission rate (travel without company)`,
      );
      return false;
    }

    const commissionCompanyAtTime = Number(rate);

    //! Tickets IN_APP cancelados: el cobro por QR/wallet ya ingresó antes de la cancelación
    //! (al cliente se le devuelve sin la comisión), así que también generan comisión.
    //! Solo para este cálculo, no afecta al Travel
    const cancelledAppTickets = travel.tickets ?? [];
    const cancelledAppCommission = cancelledAppTickets.reduce(
      (sum, ticket) => sum + Number(ticket.commission),
      0,
    );

    const ticketsAppCount =
      travel.tickets_app_count + cancelledAppTickets.length;
    const commissionAppTotal =
      Number(travel.total_commission) + cancelledAppCommission;

    //! ON CONFLICT DO NOTHING (unique de travelId del OneToOne): si dos personas generan a la
    //! vez, la segunda saltea el viaje en lugar de fallar
    const result = await this.commissionRepository
      .createQueryBuilder()
      .insert()
      .into(Commission)
      .values({
        travel: { id: travel.id },
        departure_time: travel.departure_time,
        company_name: travel.company?.name ?? null,
        commission_company: commissionCompanyAtTime.toFixed(2),
        tickets_app_count: ticketsAppCount,
        commission_app_total: commissionAppTotal.toFixed(2),
        commission_company_total: (
          commissionCompanyAtTime * ticketsAppCount
        ).toFixed(2),
      })
      .orIgnore()
      .execute();

    return (result.raw as unknown[]).length > 0;
  }

  //? ============================================================================================== */
  //?                                       FindAll                                                  */
  //? ============================================================================================== */

  async findAll(filters: CommissionAdminPaginationDto) {
    const { companyId, companyEnabled } = filters;

    //! paginateAdvanced saltea los undefined: sin filtro de empresa no agrega condiciones
    const where: FindOptionsWhere<Commission> = {
      departure_time: this.departureCondition(filters),
      travel: { company: { id: companyId, enabled: companyEnabled } },
    };

    const [paginated, totals] = await Promise.all([
      paginateAdvanced(
        this.commissionRepository,
        filters,
        //! la foto del nombre y el nombre actual: se encuentra por cualquiera de los dos
        ['company_name', 'company.name'],
        ['travel.company'],
        { 'entity.departure_time': 'DESC' },
        true,
        where,
      ),
      this.getTotals(filters),
    ]);

    await this.enrichWithTravelDetails(paginated.data);

    return { ...paginated, totals };
  }

  //? ============================================================================================== */

  //! totales de TODO el filtro (no de la página). "Plataforma" es commission_company_total
  //! (tarifa de la empresa × tickets app) y el saldo es comisión app − plataforma: puede dar
  //! negativo si la tarifa supera la comisión cobrada. total_commission_company se mantiene
  //! (mismo valor que total_platform) para no romper al front que ya lo usa
  private async getTotals(filters: CommissionAdminPaginationDto) {
    const { search, companyId, companyEnabled } = filters;

    const qb = this.commissionRepository
      .createQueryBuilder('entity')
      .leftJoin('entity.travel', 'travel')
      .leftJoin('travel.company', 'company')
      .select(
        'COALESCE(SUM(entity.commission_app_total), 0)',
        'total_commission_app',
      )
      .addSelect(
        'COALESCE(SUM(entity.commission_company_total), 0)',
        'total_platform',
      )
      .addSelect(
        'COALESCE(SUM(entity.commission_app_total - entity.commission_company_total), 0)',
        'total_balance',
      );

    this.applyDepartureFilter(qb, filters);

    if (companyId !== undefined) {
      qb.andWhere('company.id = :companyId', { companyId });
    }

    if (companyEnabled !== undefined) {
      qb.andWhere('company.enabled = :companyEnabled', { companyEnabled });
    }

    if (search) {
      qb.andWhere(
        '(entity.company_name ILIKE :search OR company.name ILIKE :search)',
        { search: `%${search}%` },
      );
    }

    const raw = await qb.getRawOne<{
      total_commission_app: string;
      total_platform: string;
      total_balance: string;
    }>();

    const totalPlatform = Number(raw?.total_platform ?? 0).toFixed(2);

    return {
      total_commission_app: Number(raw?.total_commission_app ?? 0).toFixed(2),
      total_platform: totalPlatform,
      total_balance: Number(raw?.total_balance ?? 0).toFixed(2),
      total_commission_company: totalPlatform,
    };
  }

  //? ============================================================================================== */

  async findAllForCompany(companyId: number, filters: CommissionPaginationDto) {
    const where: FindOptionsWhere<Commission> = {
      travel: { company: { id: companyId } },
      departure_time: this.departureCondition(filters),
    };

    const [paginated, totals] = await Promise.all([
      paginateAdvanced(
        this.commissionRepository,
        filters,
        [],
        ['travel.company'],
        { 'entity.departure_time': 'DESC' },
        true,
        where,
      ),
      this.getTotalsForCompany(companyId, filters),
    ]);

    await this.enrichWithTravelDetails(paginated.data);

    return { ...paginated, totals };
  }

  //? ============================================================================================== */

  private async getTotalsForCompany(
    companyId: number,
    filters: CommissionPaginationDto,
  ) {
    const qb = this.commissionRepository
      .createQueryBuilder('entity')
      .select(
        'SUM(entity.commission_company_total)',
        'total_commission_company',
      )
      .leftJoin('entity.travel', 'travel')
      .leftJoin('travel.company', 'company')
      .where('company.id = :companyId', { companyId });

    this.applyDepartureFilter(qb, filters);

    const raw = await qb.getRawOne<{
      total_commission_company: string | null;
    }>();

    return {
      total_commission_company: Number(
        raw?.total_commission_company ?? 0,
      ).toFixed(2),
    };
  }

  //? ============================================================================================== */

  private async enrichWithTravelDetails(commissions: Commission[]) {
    if (!commissions.length) return;

    const travelIds = commissions.map((c) => c.travel.id);

    const travels = await this.travelRepository
      .createQueryBuilder('travel')
      .leftJoinAndSelect('travel.bus', 'bus')
      .leftJoinAndSelect('travel.route', 'route')
      .leftJoinAndSelect('route.officeOrigin', 'officeOrigin')
      .leftJoinAndSelect('officeOrigin.place', 'placeOrigin')
      .leftJoinAndSelect('route.officeDestination', 'officeDestination')
      .leftJoinAndSelect('officeDestination.place', 'placeDestination')
      .where('travel.id IN (:...ids)', { ids: travelIds })
      .getMany();

    const travelMap = new Map(travels.map((t) => [t.id, t]));

    for (const commission of commissions) {
      const travel = travelMap.get(commission.travel.id);
      if (travel) {
        commission.travel.bus = travel.bus;
        commission.travel.route = travel.route;
      }
    }
  }

  //? ============================================================================================== */
  //?                                  FindAll_By_Company                                            */
  //? ============================================================================================== */

  //! una fila por empresa (todas las que cumplen el filtro, aunque estén en cero), ordenadas por
  //! saldo: las más rentables primero. Las empresas son pocas: se agrupa en SQL y se pagina en memoria.
  //!  - cerradas: comisiones ya generadas (las mismas filas que el reporte por salidas)
  //!  - vigentes: viajes activos, calculado en vivo desde los tickets con la tarifa actual de la
  //!    empresa (la comisión se genera recién al cerrar el viaje)
  //! plataforma = tarifa de la empresa × tickets app; saldo = comisión app − plataforma
  async findAllByCompany(filters: CommissionByCompanyPaginationDto) {
    const { companyId, companyEnabled, search, travelStatus } = filters;

    const companiesQb = this.companyRepository
      .createQueryBuilder('company')
      .select([
        'company.id',
        'company.name',
        'company.logo',
        'company.enabled',
        'company.commission_company',
      ])
      .orderBy('company.name', 'ASC');

    if (companyId !== undefined) {
      companiesQb.andWhere('company.id = :companyId', { companyId });
    }
    if (companyEnabled !== undefined) {
      companiesQb.andWhere('company.enabled = :companyEnabled', {
        companyEnabled,
      });
    }
    if (search) {
      companiesQb.andWhere('company.name ILIKE :search', {
        search: `%${search}%`,
      });
    }

    const [companies, closedSums, activeSums] = await Promise.all([
      companiesQb.getMany(),
      travelStatus === TravelStatus.ACTIVE
        ? []
        : this.closedCommissionSums(filters),
      travelStatus === TravelStatus.CLOSED
        ? []
        : this.activeCommissionSums(filters),
    ]);

    const rows = companies.map((company) => {
      const sums = [...closedSums, ...activeSums].filter(
        (s) => Number(s.companyId) === company.id,
      );

      const appCents = sums.reduce(
        (acc, s) => acc + toCents(s.commission_app_total),
        0,
      );
      const platformCents = sums.reduce(
        (acc, s) => acc + toCents(s.total_platform),
        0,
      );
      const ticketsAppCount = sums.reduce(
        (acc, s) => acc + Number(s.tickets_app_count),
        0,
      );

      return {
        companyId: company.id,
        companyName: company.name,
        companyLogo: company.logo,
        companyEnabled: company.enabled,
        //! tarifa ACTUAL de la empresa (informativa): las comisiones cerradas usan la del cierre
        commission_platform_rate: Number(company.commission_company).toFixed(2),
        tickets_app_count: ticketsAppCount,
        commission_app_total: fromCents(appCents),
        total_platform: fromCents(platformCents),
        total_balance: fromCents(appCents - platformCents),
        balanceCents: appCents - platformCents,
      };
    });

    rows.sort(
      (a, b) =>
        b.balanceCents - a.balanceCents ||
        a.companyName.localeCompare(b.companyName),
    );

    //! totales de todo el filtro, no de la página
    const sumCents = (field: 'commission_app_total' | 'total_platform') =>
      rows.reduce((acc, row) => acc + toCents(row[field]), 0);

    const totalAppCents = sumCents('commission_app_total');
    const totalPlatformCents = sumCents('total_platform');

    const paginated = paginateArray(
      rows.map(({ balanceCents: _, ...row }) => row),
      filters,
    );

    return {
      ...paginated,
      totals: {
        total_commission_app: fromCents(totalAppCents),
        total_platform: fromCents(totalPlatformCents),
        total_balance: fromCents(totalAppCents - totalPlatformCents),
      },
      generatedAt: new Date(),
    };
  }

  //* ============================================================================================== */

  //! salidas cerradas: suma de las comisiones generadas, por empresa
  private closedCommissionSums(filters: CommissionPaginationDto) {
    const qb = this.commissionRepository
      .createQueryBuilder('entity')
      .innerJoin('entity.travel', 'travel')
      .innerJoin('travel.company', 'company')
      .select('company.id', 'companyId')
      .addSelect(
        'COALESCE(SUM(entity.commission_app_total), 0)',
        'commission_app_total',
      )
      .addSelect(
        'COALESCE(SUM(entity.commission_company_total), 0)',
        'total_platform',
      )
      .addSelect(
        'COALESCE(SUM(entity.tickets_app_count), 0)',
        'tickets_app_count',
      )
      .groupBy('company.id');

    this.applyDepartureFilter(qb, filters);

    return qb.getRawMany<CompanyCommissionSums>();
  }

  //* ============================================================================================== */

  //! salidas vigentes: mismo cálculo que insertCommission al cerrar (tickets app vendidos y
  //! cancelados, cuya comisión ya ingresó), con la tarifa actual de la empresa. SUM de la tarifa
  //! por ticket = tarifa × tickets
  private activeCommissionSums(filters: CommissionPaginationDto) {
    const { from, to } = this.departureBounds(filters);

    const qb = this.ticketRepository
      .createQueryBuilder('ticket')
      .innerJoin('ticket.travel', 'travel')
      .innerJoin('travel.company', 'company')
      .select('company.id', 'companyId')
      .addSelect('COALESCE(SUM(ticket.commission), 0)', 'commission_app_total')
      .addSelect(
        'COALESCE(SUM(company.commission_company), 0)',
        'total_platform',
      )
      .addSelect('COUNT(ticket.id)', 'tickets_app_count')
      .where('travel.travel_status = :active', { active: TravelStatus.ACTIVE })
      .andWhere('ticket.type = :appType', { appType: TicketType.IN_APP })
      .andWhere('ticket.status IN (:...statuses)', {
        statuses: [TicketStatus.SOLD, TicketStatus.CANCELLED],
      })
      .groupBy('company.id');

    if (from) qb.andWhere('travel.departure_time >= :from', { from });
    if (to) qb.andWhere('travel.departure_time <= :to', { to });

    return qb.getRawMany<CompanyCommissionSums>();
  }

  //? ============================================================================================== */
  //?                                   Filtro de fechas                                             */
  //? ============================================================================================== */

  //! días completos en hora de Bolivia (-04:00). Antes un endDate sin startDate se ignoraba
  private departureBounds({
    startDate,
    endDate,
  }: CommissionPaginationDto): DepartureBounds {
    return {
      from: startDate ? new Date(`${startDate}T00:00:00-04:00`) : undefined,
      to: endDate ? new Date(`${endDate}T23:59:59.999-04:00`) : undefined,
    };
  }

  //! para paginateAdvanced (entiende Between / MoreThanOrEqual / LessThanOrEqual)
  private departureCondition(
    filters: CommissionPaginationDto,
  ): FindOperator<Date> | undefined {
    const { from, to } = this.departureBounds(filters);

    if (from && to) return Between(from, to);
    if (from) return MoreThanOrEqual(from);
    if (to) return LessThanOrEqual(to);
    return undefined;
  }

  //! mismo filtro para los totales (query builder con alias "entity")
  private applyDepartureFilter(
    qb: SelectQueryBuilder<Commission>,
    filters: CommissionPaginationDto,
  ) {
    const { from, to } = this.departureBounds(filters);

    if (from) qb.andWhere('entity.departure_time >= :from', { from });
    if (to) qb.andWhere('entity.departure_time <= :to', { to });
  }
}
