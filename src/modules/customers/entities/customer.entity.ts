import {
  Column,
  Entity,
  OneToOne,
  OneToMany,
  JoinTable,
  JoinColumn,
  ManyToMany,
  CreateDateColumn,
  DeleteDateColumn,
  PrimaryGeneratedColumn,
} from 'typeorm';

import { AuthProviders } from 'src/auth/enums';

import { Penalty } from './penalty.entity';
import { Passenger } from './passenger.entity';
import { Wallet } from 'src/modules/wallet/entities/wallet.entity';
import { Ticket } from 'src/modules/tickets/entities/ticket.entity';

@Entity('customers')
export class Customer {
  @PrimaryGeneratedColumn()
  id: number;

  @Column('text', { unique: true, nullable: true })
  email: string | null;

  //! select: false: antes estaba comentado y el hash salía en las respuestas del cliente
  //! (login con Google/Apple, me, listado del panel). Solo loginCustomer lo pide con addSelect
  @Column('text', {
    select: false,
    nullable: true,
  })
  password: string | null; //! pruebas

  @Column('text')
  name: string;

  @Column('text', { nullable: true })
  ci?: string | null;

  @Column('text', { nullable: true })
  phone?: string | null;

  @Column('boolean', { default: true })
  is_verified: boolean;

  @Column({ type: 'enum', enum: AuthProviders })
  provider: AuthProviders;

  @Column('text')
  idProvider: string;

  @Column({ type: 'date', nullable: true })
  birthDate?: Date | null;

  @Column('jsonb', { nullable: true })
  //! `any` a propósito: con un tipo estricto, los update() de entidades que llegan hasta Customer
  //! por relaciones (p. ej. Transaction) dejan de compilar (_QueryDeepPartialEntity)
  billingObject?: any;

  @Column('text', { nullable: true, select: false })
  sessionToken?: string | null;

  @CreateDateColumn({
    type: 'timestamptz',
  })
  createdAt: Date;

  @DeleteDateColumn({ nullable: true, select: false })
  deletedAt: Date;

  //! cuenta eliminada: la fila queda anonimizada pero SIN soft delete, para que ticket.buyer
  //! siga cargando ("Cliente eliminado") y no llegue null al front. Filtrar a mano donde corresponda
  @Column({ type: 'timestamptz', nullable: true })
  accountDeletedAt?: Date | null;

  //* ============================================================================================== */
  //*                                        Relations                                               */
  //* ============================================================================================== */

  @OneToMany(() => Ticket, (ticket) => ticket.buyer)
  ticketsBought: Ticket[];

  @ManyToMany(() => Passenger, (passenger) => passenger.customers)
  @JoinTable({
    name: 'customer_passengers',
    joinColumn: {
      name: 'customerId',
      referencedColumnName: 'id',
    },
    inverseJoinColumn: {
      name: 'passengerId',
      referencedColumnName: 'id',
    },
  })
  passengers: Passenger[];

  @OneToOne(() => Penalty, (penalty) => penalty.customer, {
    cascade: true,
    nullable: true,
  })
  @JoinColumn()
  penalty?: Penalty;

  @OneToOne(() => Wallet, (wallet) => wallet.customer, {
    cascade: true,
    nullable: true,
  })
  wallet?: Wallet;
}
