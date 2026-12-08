// Nest framework
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

// Librerías externas
import { In, Repository, SelectQueryBuilder, ObjectLiteral } from 'typeorm';

// Tipos (interfaces + enums)
import { TravelStatus } from '../travels/enums';
import { PaymentType, TicketStatus, TicketType } from '../tickets/enums';

// DTOs
import { FinanceReportDto } from './dto/finance-report.dto';
import { SalesByCashierPaginationDto } from './dto/sales-by-cashier.dto';

// Entidades
import { User } from '../users/entities/user.entity';
import { Travel } from '../travels/entities/travel.entity';
import { Ticket } from '../tickets/entities/ticket.entity';
import { Commission } from '../commissions/entities/commission.entity';

// Servicios / helpers
import { WalletService } from '../wallet/wallet.service';
import { CASHIER_ROLES } from '../users/users.service';
import { boliviaDayRange } from 'src/common/helpers/bolivia-date';
import { fromCents, toCents } from 'src/common/helpers/money';
import { paginateArray } from 'src/common/pagination/paginate-array';

//! fila agrupada de ventas por cajero (Postgres devuelve SUM como texto)
interface SalesByCashierRawRow {
  cashierId: number;
  cashierName: string;
  originPlaceId: number;
  originPlace: string;
  destinationPlaceId: number;
  destinationPlace: string;
  qr_seats: string;
  qr_amount: string;
  cash_seats: string;
  cash_amount: string;
}

@Injectable()
export class ReportsService {
  constructor(
    @InjectRepository(Travel)
    private readonly travelRepository: Repository<Travel>,

    @InjectRepository(Ticket)
    private readonly ticketRepository: Repository<Ticket>,

    @InjectRepository(Commission)
    private readonly commissionRepository: Repository<Commission>,

    @InjectRepository(User)
    private readonly userRepository: Repository<User>,

    private readonly walletService: WalletService,
  ) {}

  //? ============================================================================================== */
  //?                                        Finance                                                 */
  //? ============================================================================================== */

  //! totales para cuadrar con el banco (lo que debería haber en la cuenta de Tranet). Las fechas
  //! filtran por la fecha de SALIDA del viaje en los tres primeros; el saldo de clientes es la
  //! foto de hoy y no se filtra. total_available es una suma simple (definición del PDF)
  async finance(filters: FinanceReportDto) {
    const [
      pendingDeposits,
      pendingSales,
      totalCommissionApp,
      customersBalance,
    ] = await Promise.all([
      this.pendingDeposits(filters),
      this.pendingSales(filters),
      this.totalCommissionApp(filters),
      this.walletService.getTotalAvailableBalance(),
    ]);

    const customersBalanceCents = toCents(customersBalance);

    return {
      pending_deposits: fromCents(pendingDeposits),
      pending_sales: fromCents(pendingSales),
      customers_balance: fromCents(customersBalanceCents),
      total_commission_app: fromCents(totalCommissionApp),
      total_available: fromCents(
        pendingDeposits +
          pendingSales +
          customersBalanceCents +
          totalCommissionApp,
      ),
      generatedAt: new Date(),
    };
  }

  //* ============================================================================================== */

  //! lo que falta depositar a las empresas: viajes cerrados sin pagar (mismo cálculo que el
  //! currentDebt de GET /transactions/companies). net_to_company = QR de oficina + app neto
  private async pendingDeposits(filters: FinanceReportDto): Promise<number> {
    const qb = this.travelRepository
      .createQueryBuilder('travel')
      .select('COALESCE(SUM(travel.net_to_company), 0)', 'total')
      .where('travel.travel_status = :closed', { closed: TravelStatus.CLOSED })
      .andWhere('travel.isPaid = false');

    this.applyDateFilter(qb, 'travel.departure_time', filters);

    return this.sumCents(qb);
  }

  //* ============================================================================================== */

  //! ventas de los viajes activos que ya entraron a la cuenta de Tranet, en vivo desde los tickets
  //! (los montos del viaje se calculan recién al cerrarlo): app (QR + billetera, que ya incluye la
  //! comisión app) + QR de oficina. El efectivo no pasa por la cuenta
  private async pendingSales(filters: FinanceReportDto): Promise<number> {
    const qb = this.ticketRepository
      .createQueryBuilder('ticket')
      .innerJoin('ticket.travel', 'travel')
      .select(
        `COALESCE(SUM(CASE
          WHEN ticket.type = :app THEN ticket.qr_amount + ticket.wallet_amount
          WHEN ticket.type = :office AND ticket.payment_type = :qr THEN ticket.qr_amount
          ELSE 0 END), 0)`,
        'total',
      )
      .where('travel.travel_status = :active', { active: TravelStatus.ACTIVE })
      .andWhere('ticket.status = :sold', { sold: TicketStatus.SOLD })
      .setParameters({
        app: TicketType.IN_APP,
        office: TicketType.IN_OFFICE,
        qr: PaymentType.QR,
      });

    this.applyDateFilter(qb, 'travel.departure_time', filters);

    return this.sumCents(qb);
  }

  //* ============================================================================================== */

  //! comisión app de las comisiones generadas (columna "Total comisión app" del reporte por
  //! empresa, salidas cerradas), sin restar la plataforma
  private async totalCommissionApp(filters: FinanceReportDto): Promise<number> {
    const qb = this.commissionRepository
      .createQueryBuilder('commission')
      .select('COALESCE(SUM(commission.commission_app_total), 0)', 'total');

    this.applyDateFilter(qb, 'commission.departure_time', filters);

    return this.sumCents(qb);
  }

  //? ============================================================================================== */
  //?                                  Sales_By_Cashier                                              */
  //? ============================================================================================== */

  //! módulo Ventas del admin de empresa: una fila por cajero + origen + destino con lo vendido en
  //! oficina (QR y efectivo; la app no tiene cajero). Solo tickets vendidos (SOLD) de viajes de la
  //! empresa. Las fechas son de la venta del ticket; sin fechas = todo. Los cajeros habilitados que
  //! no vendieron aparecen en cero (sin ruta), salvo que se filtre por origen o destino
  async salesByCashier(
    companyId: number,
    filters: SalesByCashierPaginationDto,
  ) {
    const { status, cashierId, origin_placeId, destination_placeId } = filters;

    //! withDeleted: un cajero borrado sigue apareciendo con lo que vendió. Los tickets y viajes
    //! borrados se excluyen a mano
    const qb = this.ticketRepository
      .createQueryBuilder('ticket')
      .withDeleted()
      .innerJoin('ticket.travel', 'travel')
      .innerJoin('ticket.soldBy', 'cashier')
      .innerJoin('travel.route', 'route')
      .innerJoin('route.officeOrigin', 'officeOrigin')
      .innerJoin('officeOrigin.place', 'originPlace')
      .innerJoin('route.officeDestination', 'officeDestination')
      .innerJoin('officeDestination.place', 'destinationPlace')
      .select('cashier.id', 'cashierId')
      .addSelect('cashier.fullName', 'cashierName')
      .addSelect('originPlace.id', 'originPlaceId')
      .addSelect('originPlace.name', 'originPlace')
      .addSelect('destinationPlace.id', 'destinationPlaceId')
      .addSelect('destinationPlace.name', 'destinationPlace')
      .addSelect(
        'COALESCE(SUM(CASE WHEN ticket.payment_type = :qr THEN json_array_length(ticket.seats) ELSE 0 END), 0)',
        'qr_seats',
      )
      .addSelect(
        'COALESCE(SUM(CASE WHEN ticket.payment_type = :qr THEN ticket.qr_amount ELSE 0 END), 0)',
        'qr_amount',
      )
      .addSelect(
        'COALESCE(SUM(CASE WHEN ticket.payment_type = :cash THEN json_array_length(ticket.seats) ELSE 0 END), 0)',
        'cash_seats',
      )
      .addSelect(
        'COALESCE(SUM(CASE WHEN ticket.payment_type = :cash THEN ticket.total_price ELSE 0 END), 0)',
        'cash_amount',
      )
      .where('travel.companyId = :companyId', { companyId })
      .andWhere('ticket.deletedAt IS NULL')
      .andWhere('travel.deletedAt IS NULL')
      .andWhere('ticket.type = :office', { office: TicketType.IN_OFFICE })
      .andWhere('ticket.status = :sold', { sold: TicketStatus.SOLD })
      .setParameters({ qr: PaymentType.QR, cash: PaymentType.CASH })
      .groupBy('cashier.id')
      .addGroupBy('cashier.fullName')
      .addGroupBy('originPlace.id')
      .addGroupBy('originPlace.name')
      .addGroupBy('destinationPlace.id')
      .addGroupBy('destinationPlace.name');

    if (cashierId) qb.andWhere('cashier.id = :cashierId', { cashierId });
    if (origin_placeId) {
      qb.andWhere('originPlace.id = :origin_placeId', { origin_placeId });
    }
    if (destination_placeId) {
      qb.andWhere('destinationPlace.id = :destination_placeId', {
        destination_placeId,
      });
    }
    if (status) qb.andWhere('travel.travel_status = :status', { status });
    this.applyDateFilter(qb, 'ticket.createdAt', filters);

    const salesRows = await qb.getRawMany<SalesByCashierRawRow>();

    const rows = salesRows.map((row) => {
      const qrCents = toCents(row.qr_amount);
      const cashCents = toCents(row.cash_amount);
      const qrSeats = Number(row.qr_seats);
      const cashSeats = Number(row.cash_seats);

      return {
        cashierId: Number(row.cashierId),
        cashierName: row.cashierName,
        originPlaceId: Number(row.originPlaceId) as number | null,
        originPlace: row.originPlace as string | null,
        destinationPlaceId: Number(row.destinationPlaceId) as number | null,
        destinationPlace: row.destinationPlace as string | null,
        qr_seats: qrSeats,
        qr_amount: fromCents(qrCents),
        cash_seats: cashSeats,
        cash_amount: fromCents(cashCents),
        total_seats: qrSeats + cashSeats,
        total_amount: fromCents(qrCents + cashCents),
      };
    });

    //! cajeros en cero: solo sin filtro de ruta (no tienen origen ni destino)
    if (!origin_placeId && !destination_placeId) {
      const withSales = new Set(rows.map((row) => row.cashierId));

      const cashiers = await this.userRepository.find({
        select: { id: true, fullName: true },
        where: {
          company: { id: companyId },
          enabled: true,
          rol: { name: In(CASHIER_ROLES) },
          ...(cashierId ? { id: cashierId } : {}),
        },
      });

      for (const cashier of cashiers) {
        if (withSales.has(cashier.id)) continue;
        rows.push({
          cashierId: cashier.id,
          cashierName: cashier.fullName,
          originPlaceId: null,
          originPlace: null,
          destinationPlaceId: null,
          destinationPlace: null,
          qr_seats: 0,
          qr_amount: '0.00',
          cash_seats: 0,
          cash_amount: '0.00',
          total_seats: 0,
          total_amount: '0.00',
        });
      }
    }

    rows.sort(
      (a, b) =>
        a.cashierName.localeCompare(b.cashierName) ||
        a.cashierId - b.cashierId ||
        (a.originPlace ?? '').localeCompare(b.originPlace ?? '') ||
        (a.destinationPlace ?? '').localeCompare(b.destinationPlace ?? ''),
    );

    //! totales de todo el filtro, no de la página
    const totalQrCents = rows.reduce((acc, r) => acc + toCents(r.qr_amount), 0);
    const totalCashCents = rows.reduce(
      (acc, r) => acc + toCents(r.cash_amount),
      0,
    );

    return {
      ...paginateArray(rows, filters),
      totals: {
        total_seats: rows.reduce((acc, r) => acc + r.total_seats, 0),
        total_qr: fromCents(totalQrCents),
        total_cash: fromCents(totalCashCents),
        total_general: fromCents(totalQrCents + totalCashCents),
      },
    };
  }

  //? ============================================================================================== */
  //?                                       Helpers                                                  */
  //? ============================================================================================== */

  //! días completos de Bolivia. Solo startDate = desde ese día; solo endDate = hasta ese día
  private applyDateFilter<T extends ObjectLiteral>(
    qb: SelectQueryBuilder<T>,
    column: string,
    { startDate, endDate }: { startDate?: string; endDate?: string },
  ) {
    if (startDate) {
      qb.andWhere(`${column} >= :from`, {
        from: boliviaDayRange(startDate).start,
      });
    }
    if (endDate) {
      qb.andWhere(`${column} <= :to`, { to: boliviaDayRange(endDate).end });
    }
  }

  private async sumCents<T extends ObjectLiteral>(
    qb: SelectQueryBuilder<T>,
  ): Promise<number> {
    const raw = await qb.getRawOne<{ total: string }>();
    return toCents(raw?.total);
  }
}
