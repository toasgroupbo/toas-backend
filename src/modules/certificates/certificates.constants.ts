// Librerías externas
import * as path from 'path';

// Constantes
import { envs } from 'src/config/environments/environments';

//! carpeta de los certificados del BCP (no están en git: en producción solo existen en el servidor)
export const CERTS_DIR = path.join(process.cwd(), 'static', 'certs');

//! los únicos archivos que el back lee de CERTS_DIR. El BCP los renueva una vez por año
export enum BcpCertificate {
  QR_CLIENT = 'TOASL.pfx', //! mTLS para generar los QR (payments)
  H2H_SIGNING = 'ENC_TOASS_PROD.pfx', //! firma de los pagos a dueños (transactions)
  H2H_BUSINESS = 'BUSINESS_PROD.crt', //! certificado del banco para cifrar el H2H (transactions)
}

type PasswordEnv = 'BCP_PASSPHRASE' | 'H2H_PFX_PASSWORD';

export const CERTIFICATE_INFO: Record<
  BcpCertificate,
  { purpose: string; passwordEnv?: PasswordEnv }
> = {
  [BcpCertificate.QR_CLIENT]: {
    purpose: 'QR payments (mTLS with the BCP)',
    passwordEnv: 'BCP_PASSPHRASE',
  },
  [BcpCertificate.H2H_SIGNING]: {
    purpose: 'Owner payments (H2H signature)',
    passwordEnv: 'H2H_PFX_PASSWORD',
  },
  [BcpCertificate.H2H_BUSINESS]: {
    purpose: 'Owner payments (H2H encryption, bank certificate)',
  },
};

export function certificatePath(name: BcpCertificate): string {
  return path.join(CERTS_DIR, name);
}

//! contraseña configurada en las variables de entorno (undefined para el .crt)
export function configuredPassword(name: BcpCertificate): string | undefined {
  const { passwordEnv } = CERTIFICATE_INFO[name];
  return passwordEnv ? envs[passwordEnv] : undefined;
}
