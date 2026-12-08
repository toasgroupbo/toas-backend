// Nest framework
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

// Librerías externas
import { IsEnum, IsNotEmpty, IsOptional, IsString } from 'class-validator';

// Constantes
import { BcpCertificate } from '../certificates.constants';

// DTOs
import { CurrentPasswordDto } from 'src/modules/users/dto/current-password.dto';

//! campos de texto del multipart (el archivo va aparte, en "file")
export class UploadCertificateDto extends CurrentPasswordDto {
  @ApiProperty({
    enum: BcpCertificate,
    description: 'Which certificate is being replaced',
    example: BcpCertificate.QR_CLIENT,
  })
  @IsEnum(BcpCertificate)
  name: BcpCertificate;

  //! solo si el BCP mandó el .pfx con una contraseña nueva: se usa para validarlo y NO se guarda
  @ApiPropertyOptional({
    description:
      'Password of the new .pfx, only if it changed (used to validate it, never stored)',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  certPassword?: string;
}
