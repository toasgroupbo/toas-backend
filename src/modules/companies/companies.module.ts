import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { RolesModule } from '../roles/roles.module';

import { CompanyController } from './companies.controller';

import { CompanyService } from './companies.service';

import { Company } from './entities/company.entity';
import { CompanyOwner } from './entities/company-owners.entity';

//! UsersModule se importaba sin usarse
@Module({
  imports: [TypeOrmModule.forFeature([Company, CompanyOwner]), RolesModule],
  controllers: [CompanyController],
  providers: [CompanyService],
  exports: [TypeOrmModule],
})
export class CompaniesModule {}
