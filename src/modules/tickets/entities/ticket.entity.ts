import {
  Index,
  Column,
  Entity,
  ManyToOne,
  OneToMany,
  OneToOne,
  Generated,
  JoinColumn,
  CreateDateColumn,
  DeleteDateColumn,
  PrimaryGeneratedColumn,
} from 'typeorm';

import { SelectedSeatsDto } from '../dto';
import {
  TicketBillingSnapshot,
  TicketTravelSnapshot,
} from '../interfaces/ticket-snapshots.interface';

import { TicketType } from '../enums/ticket-type.enum';
import { PaymentType } from '../enums/payment-type.enum';
import { TicketStatus } from '../enums/ticket-status.enum';

import { Billing } from './billing.entity';
import { User } from 'src/modules/users/entities/user.entity';
import { Travel } from 'src/modules/travels/entities/travel.entity';
import { Customer } from 'src/modules/customers/entities/customer.entity';
import { PaymentQR } from 'src/modules/payments/entities/payment-qr.entity';
import { TravelSeat } from 'src/modules/travels/entities/travel-seat.entity';

@Entity('tickets')
export class Ticket {
  @PrimaryGeneratedColumn()
  id: number;

  //! va en el QR del ticket (link a la consulta pública). No se usa el id porque es correlativo:
  //! con él cualquiera podría recorrer los tickets ajenos. @Generated('uuid') y no un default a mano:
  //! synchronize reconoce el default uuid como "generated" y, con un default escrito a mano, vería
  //! una diferencia en cada arranque y podría recrear la columna (todos los QR quedarían inválidos).
  //! Al agregar la columna, Postgres le genera un token a cada ticket existente
  @Index({ unique: true })
  @Column({ type: 'uuid' })
  @Generated('uuid')
  publicToken: string;

  @Column({ type: 'text', default: TicketType.IN_OFFICE })
  type: TicketType;

  @Column({ type: 'text', default: PaymentType.CASH })
  payment_type: PaymentType;

  @Column({ type: 'text', default: TicketStatus.RESERVED })
  status: TicketStatus;

  @Column({ type: 'decimal', precision: 10, scale: 2, default: 0 })
  commission: string;

  @Column({ type: 'decimal', precision: 10, scale: 2 })
  total_price: string;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    default: 0,
  })
  wallet_amount: string;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    default: 0,
  })
  qr_amount: string;

  @Column('json')
  seats: SelectedSeatsDto[];

  //! nombre y CI de facturación al momento de la venta (la fila de billings se comparte por CI y se pisa)
  @Column({ type: 'jsonb', nullable: true })
  billingSnapshot?: TicketBillingSnapshot | null;

  //! empresa, origen y destino al momento de la venta (oficinas y empresa se pueden renombrar)
  @Column({ type: 'jsonb', nullable: true })
  travelSnapshot?: TicketTravelSnapshot | null;

  //! teléfono de contacto del comprador al momento de la compra en la app (el del perfil puede cambiar)
  @Column('text', { nullable: true })
  contactPhone?: string | null;

  @Column('boolean', { default: false })
  past: boolean;

  @Index()
  @Column({ type: 'timestamptz', nullable: true })
  reserve_expiresAt?: Date | null;

  @Column({ type: 'timestamptz', nullable: true, default: null })
  cancelledAt?: Date | null;

  @CreateDateColumn({
    type: 'timestamptz',
  })
  createdAt: Date;

  @DeleteDateColumn({ nullable: true, select: false })
  deletedAt: Date;

  //* ============================================================================================== */
  //*                                        Relations                                               */
  //* ============================================================================================== */

  @ManyToOne(() => Travel, (travel) => travel.tickets, { onDelete: 'CASCADE' })
  travel: Travel;

  @OneToMany(() => TravelSeat, (travelSeat) => travelSeat.ticket, {
    cascade: true,
  })
  travelSeats: TravelSeat[];

  @ManyToOne(() => User, (user) => user.ticketsSold, {
    onDelete: 'SET NULL',
    nullable: true, //! permitir null si la venta fue online
  })
  soldBy?: User;

  @ManyToOne(() => User, (user) => user.ticketsSold, {
    onDelete: 'SET NULL',
    nullable: true,
  })
  canceledBy?: User | null;

  @ManyToOne(() => Customer, (customer) => customer.ticketsBought, {
    nullable: true, //! permitir null si la venta fue en oficina
  })
  buyer?: Customer;

  @OneToOne(() => PaymentQR, (paymentQr) => paymentQr.ticket, {
    cascade: true,
    nullable: true,
  })
  @JoinColumn()
  paymentQr?: PaymentQR;

  @ManyToOne(() => Billing, (billing) => billing.tickets, { nullable: true }) //! nullable momentaneo
  billing: Billing | null;
}
