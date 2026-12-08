import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { CommissionsController } from './commissions.controller';
import { CommissionsService } from './commissions.service';
import { Commission } from './entities/commission.entity';
import { Travel } from '../travels/entities/travel.entity';
import { Ticket } from '../tickets/entities/ticket.entity';
import { Company } from '../companies/entities/company.entity';

//! registra el repositorio de Travel directo (antes importaba TravelsModule): TravelsModule importa
//! este módulo para generar la comisión al cerrar el viaje, y así no hay dependencia circular.
//! Ticket y Company: reporte por empresa (findAllByCompany)
@Module({
  imports: [TypeOrmModule.forFeature([Commission, Travel, Ticket, Company])],
  controllers: [CommissionsController],
  providers: [CommissionsService],
  exports: [CommissionsService],
})
export class CommissionsModule {}
