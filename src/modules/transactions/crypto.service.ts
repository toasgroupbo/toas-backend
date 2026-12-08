// Nest framework
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';

// Librerías externas
import * as forge from 'node-forge';

// Tipos (interfaces + enums)
import { GetBatchDetailEncrypt } from './interfaces/toEncrypt/getbatchdetail-to-encrypt.interface';
import { AuthorizedBachToEncrypt } from './interfaces/toEncrypt/authorizedbach-to-encrypt.interface';
import { ProcessMultipleToEncrypt } from './interfaces/toEncrypt/processmultiple-to-encrypt.interface';

// Constantes
import { envs } from 'src/config/environments/environments';
import { BcpCertificate } from '../certificates/certificates.constants';

// Servicios / helpers
import {
  readPfx,
  readCertificate,
} from '../certificates/helpers/certificate-reader';
import { ReloadableCertificate } from '../certificates/helpers/reloadable-certificate';

interface EncryptedPayload {
  data: string;
  signature: string;
}

//! Cifrado del H2H del BCP (ver "Encriptar,FIrmar.pdf" del manual): AES-CBC con clave e IV
//! derivados por PBKDF2 del public key de BUSINESS_PROD.crt, tanto para enviar como para leer
//! las respuestas. La firma (SHA256) usa la clave privada de ENC_TOASS_PROD.pfx
@Injectable()
export class CryptoService implements OnModuleInit {
  private readonly logger = new Logger(CryptoService.name);

  //! se recargan solos cuando se sube uno nuevo (POST /multimedia/certificates). Si faltan o no abren,
  //! la app arranca igual y solo fallan los pagos a dueños (antes la app no arrancaba)
  private readonly businessCert = new ReloadableCertificate(
    BcpCertificate.H2H_BUSINESS,
    readCertificate,
    this.logger,
  );

  private readonly signingKey = new ReloadableCertificate(
    BcpCertificate.H2H_SIGNING,
    (pfx) => readPfx(pfx, envs.H2H_PFX_PASSWORD).privateKey,
    this.logger,
  );

  onModuleInit() {
    this.businessCert.refresh();
    this.signingKey.refresh();
  }

  //? ============================================================================================== ?/
  //?                                     EncryptData                                                ?/
  //? ============================================================================================== ?/

  //! se cifra una COPIA con las credenciales: antes se modificaba el payload recibido y, como
  //! transactions.processRequest apunta al mismo objeto, la contraseña del H2H quedaba guardada en la BD
  encryptProcessMultiple(payload: ProcessMultipleToEncrypt): EncryptedPayload {
    return this.encryptAndSign({
      ...payload,
      companyId: +envs.H2H_COMPANYID,
      password: envs.H2H_PASSWORD_PAYLOAD,
    });
  }

  //? ============================================================================================== ?/

  encryptAuthorizedBatch(payload: AuthorizedBachToEncrypt): EncryptedPayload {
    return this.encryptAndSign({
      ...payload,
      companyId: +envs.H2H_COMPANYID,
      password: envs.H2H_PASSWORD_PAYLOAD_AUTH,
    });
  }

  //? ============================================================================================== ?/

  encryptGetBatchDetail(payload: GetBatchDetailEncrypt): EncryptedPayload {
    return this.encryptAndSign({
      ...payload,
      companyId: +envs.H2H_COMPANYID,
      password: envs.H2H_PASSWORD_PAYLOAD_AUTH,
    });
  }

  //? ============================================================================================== ?/
  //?                                     DecryptData                                                ?/
  //? ============================================================================================== ?/

  decryptData<T = unknown>(encryptedBase64: string): T {
    const encryptedBytes = forge.util.decode64(encryptedBase64);
    const { key, iv } = this.deriveKeyAndIV(this.businessCert.get());

    const decipher = forge.cipher.createDecipher('AES-CBC', key);
    decipher.start({ iv });
    decipher.update(forge.util.createBuffer(encryptedBytes));

    if (!decipher.finish()) {
      throw new Error('Decryption failed');
    }

    const decryptedBytes = decipher.output.getBytes();
    const result = Buffer.from(decryptedBytes, 'binary').toString('utf8');

    return JSON.parse(result) as T;
  }

  //? ============================================================================================== ?/

  private encryptAndSign(payload: object): EncryptedPayload {
    const data = this.encryptPayload(payload);
    return { data, signature: this.signData(data) };
  }

  //? ============================================================================================== ?/

  private encryptPayload(payload: object): string {
    const dataBytes = forge.util.encodeUtf8(JSON.stringify(payload));
    const { key, iv } = this.deriveKeyAndIV(this.businessCert.get());

    const cipher = forge.cipher.createCipher('AES-CBC', key);
    cipher.start({ iv });
    cipher.update(forge.util.createBuffer(dataBytes));
    cipher.finish();

    return forge.util.encode64(cipher.output.getBytes());
  }

  //? ============================================================================================== ?/

  private signData(data: string): string {
    const md = forge.md.sha256.create();
    md.update(data, 'utf8');
    const signature = (this.signingKey.get() as forge.pki.rsa.PrivateKey).sign(
      md,
    );
    return forge.util.encode64(signature);
  }

  //? ============================================================================================== ?/

  private deriveKeyAndIV(cert: forge.pki.Certificate): {
    key: string;
    iv: string;
  } {
    //! los tipos de node-forge devuelven any acá
    const rsaPublicKeyAsn1 = forge.pki.publicKeyToRSAPublicKey(
      cert.publicKey,
    ) as forge.asn1.Asn1;
    const publicKeyDer = forge.asn1.toDer(rsaPublicKeyAsn1).bytes();

    const md = forge.md.sha256.create();
    md.update(publicKeyDer);
    const passwordBytes = md.digest().getBytes();

    const salt = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]).toString('binary');
    const derived = forge.pkcs5.pbkdf2(passwordBytes, salt, 1000, 48);

    return {
      key: derived.slice(0, 32),
      iv: derived.slice(32, 48),
    };
  }
}
