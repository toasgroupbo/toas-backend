import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { OwnersController } from './owners.controller';
import { OwnersService } from './owners.service';
import { Owner } from './entities/owner.entity';

import { UsersModule } from '../users/users.module';

//! UsersModule: verifyPassword al cambiar la cuenta bancaria. BusesModule y RolesModule se importaban
//! sin usarse (el service lee el rol con el manager)
@Module({
  imports: [TypeOrmModule.forFeature([Owner]), UsersModule],
  controllers: [OwnersController],
  providers: [OwnersService],
  exports: [OwnersService, TypeOrmModule],
})
export class OwnersModule {}
