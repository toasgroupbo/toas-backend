// Librerías externas
import {
  Column,
  Entity,
  OneToOne,
  CreateDateColumn,
  PrimaryGeneratedColumn,
} from 'typeorm';

// Tipos (interfaces + enums)
import { QrCallbackResponse } from '../interfaces/qr-callback-response.interface';

// Entidades
import { Ticket } from 'src/modules/tickets/entities/ticket.entity';
import { WalletTransaction } from 'src/modules/wallet/entities/wallet-transactions.entity';

export enum PaymentStatusEnum {
  PAID = 'PAID',
  PENDING = 'PENDING',
  CANCELLED = 'CANCELLED',
}

//! también es el `name` del primer collector que se manda al BCP y vuelve en el callback
export enum QrPaymentTypeEnum {
  TICKET = 'TICKET',
  WALLET_RECHARGE = 'WALLET_RECHARGE',
}

//! name de los collectors de recarga: uno por cliente, con { customerId, amount } en el value
export const CUSTOMER_RECHARGE_COLLECTOR = 'CUSTOMER_RECHARGE';

@Entity('payments-qr')
export class PaymentQR {
  @PrimaryGeneratedColumn()
  id: number;

  @Column('text')
  qrId: string;

  @Column('text')
  qrImage: string;

  @Column({ type: 'decimal', precision: 10, scale: 2 })
  amount: string;

  @Column({ type: 'text' })
  expirationDate: string;

  @Column('text', { unique: true })
  IdCorrelation: string;

  @Column({ type: 'text' })
  state: string;

  @Column({ type: 'text' })
  message: string;

  @Column('jsonb', { nullable: true })
  data: QrCallbackResponse;

  @Column('text', { default: PaymentStatusEnum.PENDING })
  status: PaymentStatusEnum;

  @Column('text', { default: QrPaymentTypeEnum.TICKET })
  payment_type: QrPaymentTypeEnum;

  @CreateDateColumn({
    type: 'timestamptz',
  })
  createdAt: Date;

  //* ============================================================================================== */
  //*                                        Relations                                               */
  //* ============================================================================================== */

  @OneToOne(() => Ticket, (ticket) => ticket.paymentQr, { nullable: true })
  ticket?: Ticket | null;

  @OneToOne(() => WalletTransaction, (transaction) => transaction.paymentQr, {
    nullable: true,
  })
  walletTransaction?: WalletTransaction | null;
}
