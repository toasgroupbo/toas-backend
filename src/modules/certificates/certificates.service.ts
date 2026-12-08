// Nest framework
import { BadRequestException, Injectable, Logger } from '@nestjs/common';

// Librerías externas
import { promises as fs } from 'fs';

// Constantes
import {
  CERTS_DIR,
  BcpCertificate,
  CERTIFICATE_INFO,
  certificatePath,
  configuredPassword,
} from './certificates.constants';

// DTOs
import { UploadCertificateDto } from './dto/upload-certificate.dto';

// Entidades
import { User } from '../users/entities/user.entity';

// Servicios / helpers
import { UsersService } from '../users/users.service';
import {
  CertificateSummary,
  summarizeCertificate,
  validateCertificateFile,
} from './helpers/certificate-reader';

type CertificateStatus = 'OK' | 'MISSING' | 'INVALID';

@Injectable()
export class CertificatesService {
  private readonly logger = new Logger(CertificatesService.name);

  constructor(private readonly usersService: UsersService) {}

  //? ============================================================================================== */
  //?                                        FindAll                                                 */
  //? ============================================================================================== */

  //! estado de los 3 certificados con la contraseña configurada: para saber cuándo pedir los nuevos
  async findAll() {
    return await Promise.all(
      Object.values(BcpCertificate).map((name) => this.describe(name)),
    );
  }

  //? ============================================================================================== */
  //?                                        Upload                                                  */
  //? ============================================================================================== */

  //! reemplaza un certificado (el BCP los renueva una vez por año). Se valida antes de guardarlo, se
  //! guarda una copia del anterior y el back lo empieza a usar sin reiniciar (ReloadableCertificate)
  async upload(
    file: Express.Multer.File | undefined,
    dto: UploadCertificateDto,
    actor: User,
  ) {
    if (!file?.buffer?.length) {
      throw new BadRequestException(
        'Send the certificate file in the "file" field',
      );
    }

    await this.usersService.verifyPassword(actor.id, dto.currentPassword);

    const { name, certPassword } = dto;
    const { passwordEnv } = CERTIFICATE_INFO[name];

    if (!passwordEnv && certPassword !== undefined) {
      throw new BadRequestException(
        `certPassword only applies to .pfx certificates, not to ${name}`,
      );
    }

    const envPassword = configuredPassword(name);
    const summary = this.validate(
      name,
      file.buffer,
      certPassword ?? envPassword,
    );

    if (summary && summary.expiresAt.getTime() <= Date.now()) {
      throw new BadRequestException(
        `The certificate expired on ${summary.expiresAt.toISOString()}`,
      );
    }

    await this.save(name, file.buffer);
    this.logger.log(
      `📜 Certificado ${name} reemplazado por el user ${actor.id}`,
    );

    const passwordChanged =
      certPassword !== undefined && certPassword !== envPassword;

    return {
      name,
      purpose: CERTIFICATE_INFO[name].purpose,
      ...summary,
      passwordChanged,
      message: passwordChanged
        ? `Saved, but its password is different: update ${passwordEnv} in production and restart the app. Until then the previous certificate stays in use`
        : 'Saved: the new certificate is used from the next payment, without restarting',
    };
  }

  //? ============================================================================================== */
  //?                                        Helpers                                                 */
  //? ============================================================================================== */

  private validate(
    name: BcpCertificate,
    buffer: Buffer,
    password: string | undefined,
  ): CertificateSummary | null {
    try {
      const certificate = validateCertificateFile(name, buffer, password ?? '');
      return certificate ? summarizeCertificate(certificate) : null;
    } catch {
      throw new BadRequestException(
        CERTIFICATE_INFO[name].passwordEnv
          ? `The .pfx could not be opened: wrong file or password. If the BCP sent a new password, send it in certPassword`
          : 'The file is not a valid certificate (.crt in PEM or DER)',
      );
    }
  }

  //! copia del anterior (<nombre>.<fecha>.bak) y escritura atómica: se escribe un temporal y se renombra,
  //! así el back nunca lee un archivo a medio escribir
  private async save(name: BcpCertificate, buffer: Buffer) {
    const target = certificatePath(name);
    await fs.mkdir(CERTS_DIR, { recursive: true });

    const exists = await fs
      .access(target)
      .then(() => true)
      .catch(() => false);

    if (exists) {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      await fs.copyFile(target, `${target}.${stamp}.bak`);
    }

    const temporary = `${target}.uploading`;
    await fs.writeFile(temporary, buffer);
    await fs.rename(temporary, target);
  }

  private async describe(name: BcpCertificate) {
    const base = { name, purpose: CERTIFICATE_INFO[name].purpose };

    let buffer: Buffer;
    let updatedAt: Date;
    try {
      buffer = await fs.readFile(certificatePath(name));
      updatedAt = (await fs.stat(certificatePath(name))).mtime;
    } catch {
      return { ...base, status: 'MISSING' as CertificateStatus };
    }

    try {
      const certificate = validateCertificateFile(
        name,
        buffer,
        configuredPassword(name) ?? '',
      );
      return {
        ...base,
        status: 'OK' as CertificateStatus,
        updatedAt,
        ...(certificate ? summarizeCertificate(certificate) : {}),
      };
    } catch {
      //! el archivo no abre con la contraseña configurada (o no es un certificado)
      return { ...base, status: 'INVALID' as CertificateStatus, updatedAt };
    }
  }
}
