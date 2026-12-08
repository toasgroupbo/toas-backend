// Librerías externas
import * as tls from 'tls';
import * as forge from 'node-forge';

// Constantes
import { BcpCertificate } from '../certificates.constants';

export interface CertificateSummary {
  subject: string;
  issuer: string;
  validFrom: Date;
  expiresAt: Date;
  daysLeft: number;
}

//? ============================================================================================== */
//?                                        Readers                                                 */
//? ============================================================================================== */

//! .crt en PEM o DER (mismo criterio que usaba CryptoService)
export function readCertificate(buffer: Buffer): forge.pki.Certificate {
  const content = buffer.toString('utf8');

  if (content.includes('BEGIN CERTIFICATE')) {
    return forge.pki.certificateFromPem(content.trim());
  }

  const asn1 = forge.asn1.fromDer(buffer.toString('binary'));
  return forge.pki.certificateFromAsn1(asn1);
}

//! abre el .pfx con node-forge (lanza si la contraseña o el archivo están mal). Se queda con la
//! última clave privada, igual que el código original de CryptoService
export function readPfx(
  buffer: Buffer,
  password: string,
): {
  privateKey: forge.pki.PrivateKey;
  certificate: forge.pki.Certificate | null;
} {
  const p12Asn1 = forge.asn1.fromDer(buffer.toString('binary'));
  const p12 = forge.pkcs12.pkcs12FromAsn1(p12Asn1, password);

  let privateKey: forge.pki.PrivateKey | null = null;
  for (const safeContent of p12.safeContents) {
    for (const safeBag of safeContent.safeBags) {
      if (safeBag.key) privateKey = safeBag.key;
    }
  }

  if (!privateKey) {
    throw new Error('No se pudo extraer la clave privada del PFX');
  }

  return { privateKey, certificate: findCertificateOfKey(p12, privateKey) };
}

//! el certificado del .pfx que corresponde a la clave (el .pfx puede traer también la cadena)
function findCertificateOfKey(
  p12: forge.pkcs12.Pkcs12Pfx,
  privateKey: forge.pki.PrivateKey,
): forge.pki.Certificate | null {
  const bags = p12.getBags({ bagType: forge.pki.oids.certBag })[
    forge.pki.oids.certBag
  ];
  const certificates = (bags ?? [])
    .map((bag) => bag.cert)
    .filter((cert): cert is forge.pki.Certificate => !!cert);

  const keyModulus = (privateKey as forge.pki.rsa.PrivateKey).n;
  const own = certificates.find((cert) =>
    (cert.publicKey as forge.pki.rsa.PublicKey).n?.equals(keyModulus),
  );

  return own ?? certificates[0] ?? null;
}

//? ============================================================================================== */
//?                                      Validación                                                */
//? ============================================================================================== */

//! valida el archivo como lo va a usar el back y devuelve su certificado (para ver el vencimiento).
//! TOASL.pfx lo usa Node (https.Agent), así que se valida con tls; para el resumen se intenta
//! con node-forge, que puede no entender algunos .pfx (en ese caso el resumen queda en null)
export function validateCertificateFile(
  name: BcpCertificate,
  buffer: Buffer,
  password: string,
): forge.pki.Certificate | null {
  switch (name) {
    case BcpCertificate.QR_CLIENT:
      tls.createSecureContext({ pfx: buffer, passphrase: password });
      try {
        return readPfx(buffer, password).certificate;
      } catch {
        return null;
      }

    case BcpCertificate.H2H_SIGNING:
      return readPfx(buffer, password).certificate;

    case BcpCertificate.H2H_BUSINESS:
      return readCertificate(buffer);
  }
}

export function summarizeCertificate(
  certificate: forge.pki.Certificate,
): CertificateSummary {
  const commonName = (attributes: forge.pki.CertificateField[]) =>
    attributes.find((field) => field.shortName === 'CN')?.value as
      | string
      | undefined;

  const expiresAt = certificate.validity.notAfter;

  return {
    subject: commonName(certificate.subject.attributes) ?? '',
    issuer: commonName(certificate.issuer.attributes) ?? '',
    validFrom: certificate.validity.notBefore,
    expiresAt,
    daysLeft: Math.floor((expiresAt.getTime() - Date.now()) / 86_400_000),
  };
}
