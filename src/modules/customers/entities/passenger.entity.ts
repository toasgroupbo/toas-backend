import {
  Column,
  Entity,
  ManyToMany,
  CreateDateColumn,
  PrimaryGeneratedColumn,
} from 'typeorm';

import { Customer } from './customer.entity';

@Entity('passengers')
export class Passenger {
  @PrimaryGeneratedColumn()
  id: number;

  @Column('text')
  fullName: string;

  @Column('text', { unique: true })
  ci: string;

  //! YYYY-MM-DD (pg devuelve las columnas date como texto). null en pasajeros viejos
  @Column({ type: 'date', nullable: true })
  birthDate?: string | null;

  @CreateDateColumn({
    type: 'timestamptz',
  })
  createdAt: Date;

  //* ============================================================================================== */
  //*                                        Relations                                               */
  //* ============================================================================================== */

  @ManyToMany(() => Customer, (customers) => customers.passengers)
  customers: Customer[];
}
