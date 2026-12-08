// Nest framework
import { Module } from '@nestjs/common';

// Servicios / helpers
import { UsersModule } from '../users/users.module';
import { CertificatesService } from './certificates.service';
import { CertificatesController } from './certificates.controller';

//! subir y ver los certificados del BCP. payments y transactions los leen con ReloadableCertificate
@Module({
  imports: [UsersModule], //! verifyPassword
  controllers: [CertificatesController],
  providers: [CertificatesService],
})
export class CertificatesModule {}
