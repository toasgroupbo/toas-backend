// Nest framework
import {
  Get,
  Post,
  Body,
  UseGuards,
  Controller,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiTags, ApiConsumes, ApiBearerAuth } from '@nestjs/swagger';

// Tipos (interfaces + enums)
import { ValidPermissions, ValidResourses } from 'src/common/enums';

// Constantes
import { BcpCertificate } from './certificates.constants';

// DTOs
import { UploadCertificateDto } from './dto/upload-certificate.dto';

// Entidades
import { User } from '../users/entities/user.entity';

// Servicios / helpers
import { TwoFactorEnabledGuard } from 'src/auth/guards';
import { Auth, GetUser, Resource } from 'src/auth/decorators';
import { CertificatesService } from './certificates.service';

//! certificados del BCP: solo el super-admin. Nunca se pueden descargar
//!
@Resource(ValidResourses.CERTIFICATE)
@ApiBearerAuth('access-token')
//!

@ApiTags('Certificates')
@Controller('multimedia/certificates')
export class CertificatesController {
  constructor(private readonly certificatesService: CertificatesService) {}

  //? ============================================================================================== */
  //?                                        FindAll                                                 */
  //? ============================================================================================== */

  //!
  @Auth(ValidPermissions.READ)
  //!
  @Get()
  findAll() {
    return this.certificatesService.findAll();
  }

  //? ============================================================================================== */
  //?                                        Upload                                                  */
  //? ============================================================================================== */

  //! reemplaza un certificado: 2FA activo + contraseña de quien lo sube (es lo que firma los pagos)
  @UseGuards(TwoFactorEnabledGuard)
  @Auth(ValidPermissions.UPDATE)
  //!
  @Post()
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    required: true,
    schema: {
      type: 'object',
      required: ['file', 'name', 'currentPassword'],
      properties: {
        file: { type: 'string', format: 'binary' },
        name: { type: 'string', enum: Object.values(BcpCertificate) },
        currentPassword: { type: 'string' },
        certPassword: { type: 'string' },
      },
    },
  })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 1024 * 1024 }, //! 1 MB: un certificado pesa unos pocos KB
    }),
  )
  upload(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() dto: UploadCertificateDto,
    @GetUser() user: User,
  ) {
    return this.certificatesService.upload(file, dto, user);
  }
}
