// Nest framework
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

// Entidades
import { Route } from './entities/route.entity';

// Servicios / helpers
import { RoutesService } from './routes.service';
import { RoutesController } from './routes.controller';
import { RoutesInAppService } from './in-app/routes-in-app.service';
import { RoutesInAppController } from './in-app/routes-in-app.controller';
import { RoutesForCashierService } from './in-office/routes-for-cashiers.service';
import { RoutesForCashierController } from './in-office/routes-for-cashiers.controller';

@Module({
  imports: [TypeOrmModule.forFeature([Route])],
  controllers: [
    RoutesController,
    RoutesInAppController,
    RoutesForCashierController,
  ],
  providers: [RoutesService, RoutesInAppService, RoutesForCashierService],
  exports: [RoutesService, RoutesInAppService, TypeOrmModule],
})
export class RoutesModule {}
