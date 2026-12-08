// Nest framework
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

// Entidades
import { User } from '../users/entities/user.entity';
import { Travel } from '../travels/entities/travel.entity';
import { Ticket } from '../tickets/entities/ticket.entity';
import { Commission } from '../commissions/entities/commission.entity';

// Servicios / helpers
import { WalletModule } from '../wallet/wallet.module';
import { ReportsService } from './reports.service';
import { ReportsController } from './reports.controller';

//! solo lectura: registra los repositorios directo para no importar módulos con dependencias
//! circulares (TravelsModule, TicketsModule)
@Module({
  imports: [
    TypeOrmModule.forFeature([Travel, Ticket, Commission, User]),
    WalletModule,
  ],
  controllers: [ReportsController],
  providers: [ReportsService],
})
export class ReportsModule {}
