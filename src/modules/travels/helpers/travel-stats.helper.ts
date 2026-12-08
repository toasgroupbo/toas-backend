// Librerías externas
import { Between, EntityManager, FindOperator, MoreThanOrEqual } from 'typeorm';

// Tipos (interfaces + enums)
import { SeatType } from 'src/common/enums';
import {
  PaymentType,
  TicketStatus,
  TicketType,
} from 'src/modules/tickets/enums';

// Entidades
import { TravelSeat } from '../entities/travel-seat.entity';
import { Ticket } from 'src/modules/tickets/entities/ticket.entity';

//! Estadísticas y montos de los listados de viajes (admin, cajero, dueño). Antes había 3 copias
//! y la del admin contaba pasillos y espacios como asientos (totalBusSeats/seatsAvailable inflados)

export interface SeatStats {
  totalSeats: number;
  seatsApp: number;
  seatsQr: number;
  seatsCash: number;
  seatsAvailable: number;
}

export interface TravelAmounts {
  cash_amount: number;
  qr_amount: number;
  app_amount: number;
}

export const EMPTY_SEAT_STATS: SeatStats = {
  totalSeats: 0,
  seatsApp: 0,
  seatsQr: 0,
  seatsCash: 0,
  seatsAvailable: 0,
};

export const EMPTY_AMOUNTS: TravelAmounts = {
  cash_amount: 0,
  qr_amount: 0,
  app_amount: 0,
};

//? ============================================================================================== */

//! solo celdas de tipo asiento. Con cashierId, seatsQr/seatsCash cuentan solo lo que vendió ese cajero
export async function getSeatStats(
  manager: EntityManager,
  travelIds: number[],
  cashierId?: number,
): Promise<Map<number, SeatStats>> {
  if (!travelIds.length) return new Map();

  const byCashier = cashierId ? 'AND t.soldById = :cashierId' : '';

  const raw = await manager
    .createQueryBuilder(TravelSeat, 'ts')
    .leftJoin('ts.ticket', 't')
    .select('ts.travelId', 'travelId')
    .addSelect(
      `SUM(CASE WHEN ts.type = :seatType THEN 1 ELSE 0 END)`,
      'totalSeats',
    )
    .addSelect(
      `SUM(CASE WHEN ts.type = :seatType AND t.id IS NOT NULL AND t.type = :app AND t.status = :sold THEN 1 ELSE 0 END)`,
      'seatsApp',
    )
    .addSelect(
      `SUM(CASE WHEN ts.type = :seatType AND t.id IS NOT NULL AND t.type = :office AND t.payment_type = :qr AND t.status = :sold ${byCashier} THEN 1 ELSE 0 END)`,
      'seatsQr',
    )
    .addSelect(
      `SUM(CASE WHEN ts.type = :seatType AND t.id IS NOT NULL AND t.type = :office AND t.payment_type = :cash AND t.status = :sold ${byCashier} THEN 1 ELSE 0 END)`,
      'seatsCash',
    )
    //! una reserva vencida que todavía no se marcó EXPIRED también cuenta como libre (mismo criterio
    //! que TicketExpirationService). Así los listados que no vencen antes de contar (dashboard)
    //! no la cuentan como ocupada
    .addSelect(
      `SUM(CASE WHEN ts.type = :seatType AND (
          t.id IS NULL
          OR t.status IN (:cancelled, :cancelledForClose, :expired)
          OR (t.status IN (:reserved, :pendingPayment) AND t.reserve_expiresAt < NOW())
        ) THEN 1 ELSE 0 END)`,
      'seatsAvailable',
    )
    .where('ts.travelId IN (:...ids)', { ids: travelIds })
    .groupBy('ts.travelId')
    .setParameters({
      seatType: SeatType.SEAT,
      app: TicketType.IN_APP,
      office: TicketType.IN_OFFICE,
      qr: PaymentType.QR,
      cash: PaymentType.CASH,
      sold: TicketStatus.SOLD,
      cancelled: TicketStatus.CANCELLED,
      cancelledForClose: TicketStatus.CANCELLED_FOR_CLOSE,
      expired: TicketStatus.EXPIRED,
      reserved: TicketStatus.RESERVED,
      pendingPayment: TicketStatus.PENDING_PAYMENT,
      ...(cashierId ? { cashierId } : {}),
    })
    .getRawMany<Record<keyof SeatStats | 'travelId', string>>();

  return new Map(
    raw.map((r) => [
      Number(r.travelId),
      {
        totalSeats: Number(r.totalSeats),
        seatsApp: Number(r.seatsApp),
        seatsQr: Number(r.seatsQr),
        seatsCash: Number(r.seatsCash),
        seatsAvailable: Number(r.seatsAvailable),
      },
    ]),
  );
}

//? ============================================================================================== */

//! montos en tiempo real desde los tickets vendidos (app = neto sin comisión).
//! Con cashierId, qr y cash son solo los de ese cajero; app siempre es del viaje entero
export async function getRealtimeAmounts(
  manager: EntityManager,
  travelIds: number[],
  cashierId?: number,
): Promise<Map<number, TravelAmounts>> {
  if (!travelIds.length) return new Map();

  const byCashier = cashierId ? 'AND t.soldById = :cashierId' : '';

  const raw = await manager
    .createQueryBuilder(Ticket, 't')
    .select('t.travelId', 'travelId')
    .addSelect(
      `SUM(CASE WHEN t.type = :app AND t.status = :sold
            THEN CAST(t.qr_amount AS decimal) + CAST(t.wallet_amount AS decimal) - CAST(t.commission AS decimal)
            ELSE 0 END)`,
      'app_amount',
    )
    .addSelect(
      `SUM(CASE WHEN t.type = :office AND t.status = :sold AND t.payment_type = :qr ${byCashier}
            THEN CAST(t.qr_amount AS decimal)
            ELSE 0 END)`,
      'qr_amount',
    )
    .addSelect(
      `SUM(CASE WHEN t.type = :office AND t.status = :sold AND t.payment_type = :cash ${byCashier}
            THEN CAST(t.total_price AS decimal)
            ELSE 0 END)`,
      'cash_amount',
    )
    .where('t.travelId IN (:...ids)', { ids: travelIds })
    .setParameters({
      app: TicketType.IN_APP,
      office: TicketType.IN_OFFICE,
      sold: TicketStatus.SOLD,
      qr: PaymentType.QR,
      cash: PaymentType.CASH,
      ...(cashierId ? { cashierId } : {}),
    })
    .groupBy('t.travelId')
    .getRawMany<Record<keyof TravelAmounts | 'travelId', string | null>>();

  return new Map(
    raw.map((r) => [
      Number(r.travelId),
      {
        cash_amount: Number(r.cash_amount) || 0,
        qr_amount: Number(r.qr_amount) || 0,
        app_amount: Number(r.app_amount) || 0,
      },
    ]),
  );
}

//? ============================================================================================== */

//! viajes cerrados: los montos guardados al cerrar. Activos: en tiempo real
export function amountsFor(
  travel: {
    id: number;
    travel_status: string;
    cash_amount: string;
    qr_amount: string;
    app_amount: string;
  },
  realtime: Map<number, TravelAmounts>,
  closedStatus: string,
): TravelAmounts {
  if (travel.travel_status !== closedStatus) {
    return realtime.get(travel.id) ?? EMPTY_AMOUNTS;
  }
  return {
    cash_amount: Number(travel.cash_amount),
    qr_amount: Number(travel.qr_amount),
    app_amount: Number(travel.app_amount),
  };
}

//? ============================================================================================== */

export function sumAmounts(amounts: TravelAmounts[]) {
  const totals = amounts.reduce(
    (acc, a) => {
      acc.cash += a.cash_amount;
      acc.qr += a.qr_amount;
      acc.app += a.app_amount;
      return acc;
    },
    { cash: 0, qr: 0, app: 0 },
  );

  return {
    cash: parseFloat(totals.cash.toFixed(2)),
    qr: parseFloat(totals.qr.toFixed(2)),
    app: parseFloat(totals.app.toFixed(2)),
    total: parseFloat((totals.cash + totals.qr + totals.app).toFixed(2)),
  };
}

//? ============================================================================================== */

//! días completos en hora de Bolivia (-04:00): solo startDate = desde ese día en adelante
export function departureFilter(
  startDate?: string,
  endDate?: string,
): FindOperator<Date> | undefined {
  if (startDate && endDate) {
    return Between(
      new Date(`${startDate}T00:00:00-04:00`),
      new Date(`${endDate}T23:59:59.999-04:00`),
    );
  }
  if (startDate) {
    return MoreThanOrEqual(new Date(`${startDate}T00:00:00-04:00`));
  }
  return undefined;
}
