import {
  Column,
  Entity,
  OneToOne,
  UpdateDateColumn,
  PrimaryGeneratedColumn,
} from 'typeorm';

import { Customer } from './customer.entity';

@Entity('penalties')
export class Penalty {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ default: 0 })
  failedCount: number;

  //! timestamptz como el resto de las fechas (antes `timestamp` sin zona: dependía de la zona
  //! horaria del servidor). Al cambiar el tipo, synchronize recrea la columna y los bloqueos
  //! vigentes se pierden una vez: ver docs/backend/penalties-timestamptz.sql para conservarlos
  @Column({ type: 'timestamptz', nullable: true })
  windowStartedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  blockedUntil: Date | null;

  @UpdateDateColumn()
  updatedAt: Date;

  //* ============================================================================================== */
  //*                                        Relations                                               */
  //* ============================================================================================== */

  @OneToOne(() => Customer, (customer) => customer.penalty)
  customer: Customer;
}
