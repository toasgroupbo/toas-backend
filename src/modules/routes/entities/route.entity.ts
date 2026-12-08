// Nest framework
import { BadRequestException } from '@nestjs/common';

// Librerías externas
import {
  Column,
  Entity,
  ManyToOne,
  OneToMany,
  BeforeInsert,
  BeforeUpdate,
  CreateDateColumn,
  DeleteDateColumn,
  PrimaryGeneratedColumn,
} from 'typeorm';

// Entidades
import { Office } from 'src/modules/offices/entities/office.entity';
import { Travel } from 'src/modules/travels/entities/travel.entity';

@Entity('routes')
export class Route {
  @PrimaryGeneratedColumn()
  id: number;

  //! no se usa (el estado lo lleva `enabled`). Se deja porque sacarla borra la columna de la BD
  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Column('text', { array: true, default: [] })
  pass_by: string[];

  @Column({ type: 'int', default: 1 })
  travel_hours: number;

  @CreateDateColumn({
    type: 'timestamptz',
  })
  createdAt: Date;

  @Column('boolean', { default: true })
  enabled: boolean;

  /* @DeleteDateColumn({ nullable: true, select: false })
  deletedAt: Date; */

  //* ============================================================================================== */
  //*                                        Relations                                               */
  //* ============================================================================================== */

  @ManyToOne(() => Office, (office) => office.origenRoutes, { eager: true })
  officeOrigin: Office;

  @ManyToOne(() => Office, (office) => office.destinationRoutes, {
    eager: true,
  })
  officeDestination: Office;

  @OneToMany(() => Travel, (travel) => travel.route)
  travel: Travel[];

  //* ============================================================================================== */
  //*                                        Functions                                               */
  //* ============================================================================================== */

  //! red de seguridad (RoutesService ya lo valida). Antes comparaba los objetos, que nunca son iguales
  @BeforeInsert()
  @BeforeUpdate()
  validateOriginAndDestination() {
    const originId = this.officeOrigin?.id;
    if (originId && originId === this.officeDestination?.id) {
      throw new BadRequestException(
        'The origin and destination offices must be different',
      );
    }
  }
}
