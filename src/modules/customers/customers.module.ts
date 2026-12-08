import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';
import { Customer } from './entities/customer.entity';
import { Ticket } from '../tickets/entities/ticket.entity';

import { CustomersInAppController } from './in-app/customers-in-app.controller';
import { CustomersInAppService } from './in-app/customers-in-app.service';

import { CustomersForCashiersController } from './in-office/customers-for-cashiers.controller';
import { CustomersForCashierService } from './in-office/customers-for-cashiers.service';

import { PassengersService } from './passengers.service';
import { Passenger } from './entities/passenger.entity';

import { PenaltiesService } from './penalties.service';
import { Penalty } from './entities/penalty.entity';

import { WalletModule } from '../wallet/wallet.module';
import { SettingsModule } from '../settings/settings.module';

//! solo usa el repositorio de Ticket: antes importaba TicketsModule entero (con forwardRef,
//! porque TicketsModule también importa este módulo)
@Module({
  imports: [
    TypeOrmModule.forFeature([Customer, Passenger, Penalty, Ticket]),
    WalletModule,
    SettingsModule,
  ],
  controllers: [
    CustomersController,
    CustomersInAppController,
    CustomersForCashiersController,
  ],
  providers: [
    CustomersService,
    PenaltiesService,
    PassengersService,
    CustomersInAppService,
    CustomersForCashierService,
  ],
  exports: [
    TypeOrmModule,
    CustomersService,
    PenaltiesService,
    PassengersService,
  ],
})
export class CustomersModule {}
