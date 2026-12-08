// Nest framework
import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

// Librerías externas
import { Repository, EntityManager } from 'typeorm';

// Entidades
import {
  TransactionType,
  WalletTransaction,
} from './entities/wallet-transactions.entity';
import { Wallet } from './entities/wallet.entity';
import { PaymentQR } from '../payments/entities/payment-qr.entity';
import { Ticket } from 'src/modules/tickets/entities/ticket.entity';
import { Customer } from 'src/modules/customers/entities/customer.entity';

// Servicios / helpers
import { SettingsService } from '../settings/settings.service';

//! por qué se devuelve un débito de wallet (queda en el metadata del débito y del ajuste)
export type WalletRestoreReason =
  | 'ticket_expired'
  | 'ticket_cancelled'
  | 'travel_cancelled'
  | 'travel_closed'
  | 'qr_generation_failed';

//! los montos se operan en centavos: con decimales en punto flotante, 50 - 20.3 deja un
//! resto de 0.000000000000003 y la compra fallaba con "Insufficient wallet balance"
const toCents = (value: string | number | null | undefined): number =>
  Math.round(Number(value ?? 0) * 100);
const fromCents = (cents: number): string => (cents / 100).toFixed(2);

//! Modelo: cada CREDIT es un "bolsillo" con remainingAmount y expiresAt; las compras consumen
//! los que vencen antes (FIFO) y cada DEBIT guarda en metadata.usedCredits de dónde sacó.
//! El saldo real es la suma de los créditos vigentes; wallet.balance y balanceAfter se
//! recalculan desde ahí en cada escritura (antes no descontaban los créditos vencidos)
@Injectable()
export class WalletService {
  constructor(
    @InjectRepository(Wallet)
    private readonly walletRepository: Repository<Wallet>,

    @InjectRepository(WalletTransaction)
    private readonly transactionRepository: Repository<WalletTransaction>,

    private readonly settingsService: SettingsService,
  ) {}

  //* ============================================================================================== */
  //*                                       Helpers                                                  */
  //* ============================================================================================== */

  private getWalletRepo(manager?: EntityManager) {
    return manager?.getRepository(Wallet) ?? this.walletRepository;
  }

  private getTransactionRepo(manager?: EntityManager) {
    return (
      manager?.getRepository(WalletTransaction) ?? this.transactionRepository
    );
  }

  //* ============================================================================================== */

  //! solo lectura: no crea la wallet (antes, abrir el saldo o el listado de clientes creaba filas)
  private async findWallet(
    customer: Customer,
    manager?: EntityManager,
  ): Promise<Wallet | null> {
    return this.getWalletRepo(manager).findOne({
      where: { customer: { id: customer.id } },
    });
  }

  //* ============================================================================================== */

  //! para escribir: bloquea la fila de la wallet (o la crea) hasta el fin de la transacción.
  //! Serializa todas las operaciones de un mismo cliente (p. ej. una recarga que llega mientras compra)
  private async lockWallet(
    customer: Customer,
    manager: EntityManager,
  ): Promise<Wallet> {
    const walletRepo = this.getWalletRepo(manager);

    const selectForUpdate = () =>
      walletRepo
        .createQueryBuilder('wallet')
        .setLock('pessimistic_write')
        .where('wallet.customerId = :customerId', { customerId: customer.id })
        .getOne();

    const wallet = await selectForUpdate();
    if (wallet) return wallet;

    //! ON CONFLICT DO NOTHING (unique de customerId del OneToOne): si dos pedidos crean la wallet del
    //! mismo cliente a la vez, el segundo ya no falla con duplicate key (y su transacción entera
    //! con él); espera al primero y bloquea la fila que quedó
    await walletRepo
      .createQueryBuilder()
      .insert()
      .into(Wallet)
      .values({ customer: { id: customer.id }, balance: '0' })
      .orIgnore()
      .execute();

    const created = await selectForUpdate();
    if (!created) {
      throw new Error(`Could not create wallet for customer ${customer.id}`);
    }
    return created;
  }

  //* ============================================================================================== */

  //! suma de los créditos vigentes, en centavos. Dentro de una transacción ve los cambios propios
  private async availableCents(
    walletId: number,
    manager?: EntityManager,
  ): Promise<number> {
    const result = await this.getTransactionRepo(manager)
      .createQueryBuilder('credit')
      .select('COALESCE(SUM(credit.remainingAmount), 0)', 'total')
      .where('credit.walletId = :walletId', { walletId })
      .andWhere('credit.remainingAmount > 0')
      .andWhere('credit.expiresAt > NOW()')
      .getRawOne<{ total: string }>();

    return toCents(result?.total);
  }

  //* ============================================================================================== */

  //! vigencia configurable en Settings (antes BALANCE_EXPIRATION_DAYS). Se fija al crear el
  //! crédito: cambiar la configuración no mueve el vencimiento de los créditos que ya existen
  private async newCreditExpiry(manager?: EntityManager): Promise<Date> {
    const { walletValidityDays } =
      await this.settingsService.getAppParams(manager);

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + walletValidityDays);
    return expiresAt;
  }

  //* ============================================================================================== */

  //! agrega un CREDIT (bolsillo nuevo) y actualiza wallet.balance. La wallet tiene que venir bloqueada
  private async addCredit(
    wallet: Wallet,
    manager: EntityManager,
    data: {
      amountCents: number;
      ticket?: Ticket;
      paymentQr?: PaymentQR;
      metadata: Record<string, unknown>;
    },
  ): Promise<WalletTransaction> {
    const transactionRepo = this.getTransactionRepo(manager);

    const balanceAfter = fromCents(
      (await this.availableCents(wallet.id, manager)) + data.amountCents,
    );

    const transaction = transactionRepo.create({
      wallet,
      type: TransactionType.CREDIT,
      amount: fromCents(data.amountCents),
      remainingAmount: fromCents(data.amountCents),
      balanceAfter,
      expiresAt: await this.newCreditExpiry(manager),
      ticket: data.ticket,
      paymentQr: data.paymentQr,
      metadata: data.metadata,
    });

    wallet.balance = balanceAfter;

    await this.getWalletRepo(manager).save(wallet);
    return transactionRepo.save(transaction);
  }

  //* ============================================================================================== */
  //*                                    Credit from Recharge                                        */
  //* ============================================================================================== */

  async creditFromRecharge(data: {
    customer: Customer;
    amount: number;
    correlationId: string;
    paymentData: unknown;
    paymentQr: PaymentQR;
    manager: EntityManager;
    //! 'late_ticket_payment': QR de un ticket pagado cuando el ticket ya había vencido o se canceló
    reason?: 'wallet_recharge' | 'late_ticket_payment';
    ticketId?: number;
  }) {
    const {
      customer,
      amount,
      correlationId,
      paymentData,
      manager,
      reason = 'wallet_recharge',
      ticketId,
    } = data;

    const wallet = await this.lockWallet(customer, manager);

    //! idempotencia: un solo crédito por correlationId en cada wallet (el lock de arriba evita
    //! que dos avisos simultáneos lleguen a crear los dos)
    const existingTransaction = await this.getTransactionRepo(manager).findOne({
      where: {
        wallet: { id: wallet.id },
        metadata: { correlationId },
      },
    });

    if (existingTransaction) return existingTransaction;

    return this.addCredit(wallet, manager, {
      amountCents: toCents(amount),
      paymentQr: data.paymentQr,
      metadata: {
        reason,
        correlationId,
        paymentData,
        ...(ticketId && { ticketId }),
      },
    });
  }

  //* ============================================================================================== */
  //*                                Credit from Ticket Cancel                                       */
  //* ============================================================================================== */

  //! devuelve TODO lo pagado (wallet + QR) como crédito nuevo, menos la comisión si corresponde
  async creditFromTicketCancel(
    ticket: Ticket,
    customer: Customer,
    applyCommissionPenalty: boolean,
    manager: EntityManager,
  ) {
    const commissionCents = applyCommissionPenalty
      ? toCents(ticket.commission)
      : 0;

    const amountCents =
      toCents(ticket.wallet_amount) +
      toCents(ticket.qr_amount) -
      commissionCents;

    if (amountCents <= 0) return null;

    const wallet = await this.lockWallet(customer, manager);

    // idempotencia
    const existingCredit = await this.getTransactionRepo(manager).findOne({
      where: {
        wallet: { id: wallet.id },
        ticket: { id: ticket.id },
        type: TransactionType.CREDIT,
      },
    });

    if (existingCredit) return existingCredit;

    return this.addCredit(wallet, manager, {
      amountCents,
      ticket,
      metadata: {
        reason: 'ticket_cancelled',
        originalTicketId: ticket.id,
        originalWalletAmount: ticket.wallet_amount,
        originalQrAmount: ticket.qr_amount,
        cancelledAt: new Date().toISOString(),
      },
    });
  }

  //* ============================================================================================== */
  //*                                 Consume Wallet (FIFO)                                          */
  //* ============================================================================================== */

  async consumeForTicket(data: {
    customer: Customer;
    ticket: Ticket;
    amount: number;
    manager: EntityManager;
  }): Promise<number> {
    const { customer, ticket, manager } = data;
    const transactionRepo = this.getTransactionRepo(manager);

    const wallet = await this.lockWallet(customer, manager);

    //! red de seguridad: un ticket se debita una sola vez mientras su débito no se haya devuelto
    const activeDebit = await transactionRepo
      .createQueryBuilder('tx')
      .where('tx.walletId = :walletId', { walletId: wallet.id })
      .andWhere('tx.ticketId = :ticketId', { ticketId: ticket.id })
      .andWhere('tx.type = :type', { type: TransactionType.DEBIT })
      .andWhere(`(tx.metadata ->> 'reversedAt') IS NULL`)
      .getOne();

    if (activeDebit) return Number(activeDebit.amount);

    const amountCents = toCents(data.amount);
    let remainingCents = amountCents;
    const usedCredits: { creditId: number; amount: number }[] = [];

    const credits = await transactionRepo
      .createQueryBuilder('credit')
      .setLock('pessimistic_write')
      .where('credit.walletId = :walletId', { walletId: wallet.id })
      .andWhere('credit.remainingAmount > 0')
      .andWhere('credit.expiresAt > NOW()')
      .orderBy('credit.expiresAt', 'ASC')
      .getMany();

    for (const credit of credits) {
      if (remainingCents <= 0) break;

      const creditCents = toCents(credit.remainingAmount);
      const usedCents = Math.min(creditCents, remainingCents);

      credit.remainingAmount = fromCents(creditCents - usedCents);
      await transactionRepo.save(credit);

      usedCredits.push({ creditId: credit.id, amount: usedCents / 100 });
      remainingCents -= usedCents;
    }

    //! VALIDACIÓN CRÍTICA: si no alcanza, el throw hace rollback de los créditos ya tocados
    if (remainingCents > 0) {
      throw new BadRequestException('Insufficient wallet balance');
    }

    const usedCents = amountCents - remainingCents;

    if (usedCents > 0) {
      const balanceAfter = fromCents(
        await this.availableCents(wallet.id, manager),
      );

      const debit = transactionRepo.create({
        wallet,
        type: TransactionType.DEBIT,
        amount: fromCents(usedCents),
        balanceAfter,
        ticket,
        metadata: {
          usedCredits,
          totalAmount: usedCents / 100,
          consumedAt: new Date().toISOString(),
        },
      });

      wallet.balance = balanceAfter;

      await this.getWalletRepo(manager).save(wallet);
      await transactionRepo.save(debit);
    }

    return usedCents / 100;
  }

  //* ============================================================================================== */
  //*                             Restore Credits from Expired Ticket                                */
  //* ============================================================================================== */

  //! devuelve a la wallet lo que se debitó para un ticket que no llegó a pagarse (vencido,
  //! cancelado, viaje cancelado o falla del banco). La plata vuelve a los créditos de donde salió;
  //! si alguno ya venció, esa parte va a un crédito nuevo con vencimiento nuevo (si no, se perdía)
  async restoreCreditsFromExpiredTicket(
    ticket: Ticket,
    buyer: Customer,
    manager: EntityManager,
    reason: WalletRestoreReason = 'ticket_expired',
  ): Promise<void> {
    const transactionRepo = this.getTransactionRepo(manager);

    const wallet = await this.lockWallet(buyer, manager);

    //! TODOS los débitos del ticket sin revertir: si el banco falló y se reintentó hay más de
    //! uno (antes se tomaba uno cualquiera y podía ser el ya devuelto)
    const debits = await transactionRepo
      .createQueryBuilder('tx')
      .setLock('pessimistic_write')
      .where('tx.walletId = :walletId', { walletId: wallet.id })
      .andWhere('tx.ticketId = :ticketId', { ticketId: ticket.id })
      .andWhere('tx.type = :type', { type: TransactionType.DEBIT })
      .andWhere(`(tx.metadata ->> 'reversedAt') IS NULL`)
      .getMany();

    if (debits.length === 0) return;

    const now = new Date();

    for (const debit of debits) {
      const usedCredits = debit.metadata?.usedCredits ?? [];

      let restoredCents = 0;
      let toNewCreditCents = 0;

      for (const uc of usedCredits) {
        const usedCents = toCents(uc.amount);

        const originalCredit = await transactionRepo
          .createQueryBuilder('credit')
          .setLock('pessimistic_write')
          .where('credit.id = :id', { id: uc.creditId })
          .getOne();

        const isStillValid =
          !!originalCredit &&
          (!originalCredit.expiresAt || originalCredit.expiresAt > now);

        if (isStillValid) {
          originalCredit.remainingAmount = fromCents(
            toCents(originalCredit.remainingAmount) + usedCents,
          );
          await transactionRepo.save(originalCredit);
        } else {
          toNewCreditCents += usedCents;
        }

        restoredCents += usedCents;
      }

      debit.metadata = {
        ...debit.metadata,
        reversedAt: now.toISOString(),
        reversedBecause: reason,
      };
      await transactionRepo.save(debit);

      if (toNewCreditCents > 0) {
        await this.addCredit(wallet, manager, {
          amountCents: toNewCreditCents,
          ticket,
          metadata: {
            reason: 'restored_from_expired_credit',
            originalDebitId: debit.id,
            restoreReason: reason,
          },
        });
      }

      const balanceAfter = fromCents(
        await this.availableCents(wallet.id, manager),
      );
      wallet.balance = balanceAfter;
      await this.getWalletRepo(manager).save(wallet);

      //! fila de auditoría (no se muestra en el historial)
      await transactionRepo.save(
        transactionRepo.create({
          wallet,
          type: TransactionType.EXPIRED,
          amount: fromCents(restoredCents),
          balanceAfter,
          ticket,
          metadata: {
            originalDebitId: debit.id,
            restoredCredits: usedCredits,
            movedToNewCredit: fromCents(toNewCreditCents),
            reason,
          },
        }),
      );
    }
  }

  //* ============================================================================================== */
  //*                                   Get Available Balance                                        */
  //* ============================================================================================== */

  async getAvailableBalance(data: {
    customer: Customer;
    manager?: EntityManager;
  }): Promise<number> {
    const wallet = await this.findWallet(data.customer, data.manager);
    if (!wallet) return 0;

    return (await this.availableCents(wallet.id, data.manager)) / 100;
  }

  //* ============================================================================================== */

  //! saldo vigente de varios clientes en una sola consulta (listado del panel; antes eran 2 por
  //! cliente). Un cliente sin wallet o sin créditos vigentes no aparece en el Map (saldo 0)
  async getAvailableBalances(
    customerIds: number[],
  ): Promise<Map<number, number>> {
    const balances = new Map<number, number>();
    if (!customerIds.length) return balances;

    const rows = await this.transactionRepository
      .createQueryBuilder('credit')
      .innerJoin('credit.wallet', 'wallet')
      .select('wallet.customerId', 'customerId')
      .addSelect('COALESCE(SUM(credit.remainingAmount), 0)', 'total')
      .where('wallet.customerId IN (:...customerIds)', { customerIds })
      .andWhere('credit.remainingAmount > 0')
      .andWhere('credit.expiresAt > NOW()')
      .groupBy('wallet.customerId')
      .getRawMany<{ customerId: number; total: string }>();

    for (const row of rows) {
      balances.set(Number(row.customerId), toCents(row.total) / 100);
    }
    return balances;
  }

  //* ============================================================================================== */

  //! saldo vigente sumado de todos los clientes con cuenta activa (total del listado del panel;
  //! antes se cargaban todos los clientes y se hacían 2 consultas por cada uno)
  async getTotalAvailableBalance(): Promise<number> {
    const result = await this.transactionRepository
      .createQueryBuilder('credit')
      .innerJoin('credit.wallet', 'wallet')
      .innerJoin('wallet.customer', 'customer')
      .select('COALESCE(SUM(credit.remainingAmount), 0)', 'total')
      .where('credit.remainingAmount > 0')
      .andWhere('credit.expiresAt > NOW()')
      .andWhere('customer.accountDeletedAt IS NULL')
      .getRawOne<{ total: string }>();

    return toCents(result?.total) / 100;
  }

  //* ============================================================================================== */
  //*                                    Get Transaction History                                     */
  //* ============================================================================================== */

  //! oculta las filas de auditoría (EXPIRED) y los créditos ya vencidos (decisión de producto)
  async getBalanceHistory(customer: Customer, manager?: EntityManager) {
    const wallet = await this.findWallet(customer, manager);
    if (!wallet) return { items: [] };

    const items = await this.getTransactionRepo(manager)
      .createQueryBuilder('transaction')
      .where('transaction.walletId = :walletId', { walletId: wallet.id })
      .andWhere('transaction.type != :expiredType', {
        expiredType: TransactionType.EXPIRED,
      })
      .andWhere(
        '(transaction.expiresAt IS NULL OR transaction.expiresAt > NOW())',
      )
      .leftJoinAndSelect('transaction.ticket', 'ticket')
      .orderBy('transaction.createdAt', 'DESC')
      .getMany();

    return { items };
  }
}
