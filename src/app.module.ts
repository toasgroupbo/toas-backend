import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ThrottlerModule } from '@nestjs/throttler';
import { envs } from './config/environments/environments';

import { SettingsModule } from './modules/settings/settings.module';
import { AuthModule } from './auth/auth.module';
import { RolesModule } from './modules/roles/roles.module';

import { UsersModule } from './modules/users/users.module';
import { BankAccountsModule } from './modules/bank-accounts/bank-accounts.module';
import { CompaniesModule } from './modules/companies/companies.module';

import { OwnersModule } from './modules/owners/owners.module';
import { OfficesModule } from './modules/offices/offices.module';

import { RoutesModule } from './modules/routes/routes.module';
import { BusesModule } from './modules/buses/buses.module';
import { TravelsModule } from './modules/travels/travels.module';
import { TicketsModule } from './modules/tickets/tickets.module';

import { CustomersModule } from './modules/customers/customers.module';
import { WalletModule } from './modules/wallet/wallet.module';

import { MailModule } from './mail/mail.module';
import { FilesModule } from './files/files.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { TransactionsModule } from './modules/transactions/transactions.module';
import { DashboardsModule } from './modules/dashboards/dashboards.module';
import { CommissionsModule } from './modules/commissions/commissions.module';
import { CertificatesModule } from './modules/certificates/certificates.module';
import { ReportsModule } from './modules/reports/reports.module';

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'postgres',
      host: envs.DB_HOST,
      port: envs.DB_PORT,
      database: envs.DB_NAME_DATABASE,
      username: envs.DB_USERNAME,
      password: envs.DB_PASSWORD,
      autoLoadEntities: true,
      synchronize: true,
      //! default de las columnas @Generated('uuid') (ticket.publicToken): gen_random_uuid() viene en
      //! Postgres 13+, así que funciona aunque el usuario de la BD no pueda instalar extensiones
      //! (con el valor por defecto, uuid-ossp, el arranque fallaría en ese caso)
      uuidExtension: 'pgcrypto',
    }),

    //! no es global: solo aplica donde se usa @UseGuards(ThrottlerGuard) (hoy los endpoints de auth:
    //! login, login/2fa, login/customer, 2fa/*, forgot-password y reset-password)
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 5 }]),

    AuthModule,
    RolesModule,

    CustomersModule,
    UsersModule,

    BankAccountsModule,
    CompaniesModule,
    OwnersModule,

    BusesModule,
    OfficesModule,

    RoutesModule,

    TravelsModule,
    TicketsModule,

    FilesModule,
    MailModule,

    TransactionsModule,

    PaymentsModule,

    SettingsModule,

    WalletModule,

    DashboardsModule,

    CommissionsModule,

    CertificatesModule,

    ReportsModule,
  ],
  controllers: [],
  providers: [],
})
export class AppModule {}
