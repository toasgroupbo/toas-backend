// Nest framework
import { Injectable, Logger } from '@nestjs/common';

// Librerías externas
import * as tls from 'tls';
import * as https from 'https';
import axios from 'axios';

// Tipos (interfaces + enums)
import { QrGenerate } from '../interfaces/qr-generate.interface';
import { QrGenerateResponse } from '../interfaces/qr-generate-response.interface';

// Constantes
import { envs } from 'src/config/environments/environments';
import { BcpCertificate } from 'src/modules/certificates/certificates.constants';

// Servicios / helpers
import { ReloadableCertificate } from 'src/modules/certificates/helpers/reloadable-certificate';

//! error del BCP con su código: '00' = ok, '98' = timeout nuestro, '99' = error de comunicación,
//! cualquier otro = el que mandó el banco
export class BcpQrError extends Error {
  constructor(
    public readonly state: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'BcpQrError';
  }
}

@Injectable()
export class HttpService {
  private readonly logger = new Logger(HttpService.name);

  //! cliente con el certificado TOASL.pfx (mTLS con el BCP). Se recarga solo cuando se sube uno nuevo,
  //! y si falta o no abre la app arranca igual: solo falla la generación de QR (antes no arrancaba)
  private readonly client = new ReloadableCertificate(
    BcpCertificate.QR_CLIENT,
    (pfx) => this.createClient(pfx),
    this.logger,
  );

  constructor() {
    this.client.refresh();
  }

  private createClient(pfxBuffer: Buffer) {
    //! valida el .pfx y la contraseña ya (https.Agent recién lo haría en la primera conexión)
    tls.createSecureContext({
      pfx: pfxBuffer,
      passphrase: envs.BCP_PASSPHRASE,
    });

    const httpsAgent = new https.Agent({
      pfx: pfxBuffer,
      passphrase: envs.BCP_PASSPHRASE,
      servername: envs.BCP_SERVER_NAME,
      rejectUnauthorized: true,
      secureProtocol: 'TLSv1_2_method',
      timeout: 60000,
      keepAlive: false,
      maxSockets: 10,
    });

    return axios.create({
      baseURL: envs.BCP_URL,
      httpsAgent: httpsAgent,
      validateStatus: () => true,
      maxBodyLength: Infinity,
      maxContentLength: Infinity,
      transitional: {
        clarifyTimeoutError: true,
      },
      timeout: 60000,
    });
  }

  //? ============================================================================================== */
  //?                                   Generate_QR                                                  */
  //? ============================================================================================== */

  async generateQr(dto: QrGenerate): Promise<QrGenerateResponse> {
    let client: ReturnType<typeof axios.create>;
    try {
      client = this.client.get();
    } catch (error) {
      throw new BcpQrError(
        '99',
        'BCP certificate unavailable',
        error instanceof Error ? error.message : String(error),
      );
    }

    const controller = new AbortController();

    //! se corta a los 45 s aunque axios espere 60: el ticket está bloqueado mientras tanto
    const timeout = setTimeout(() => controller.abort(), 45000);

    try {
      const base64Auth = Buffer.from(
        `${envs.BCP_USER}:${envs.BCP_PASSWORD}`,
      ).toString('base64');

      const headers = {
        'Content-Type': 'application/json',
        'Correlation-Id': dto.IdCorrelation,
        Authorization: `Basic ${base64Auth}`,
      };

      const requestBody = {
        appUserId: envs.BCP_APP_USER_ID,
        currency: 'BOB',
        amount: dto.amount,
        gloss: dto.gloss || 'App Buses Toas',
        serviceCode: '050',
        businessCode: envs.BCP_BUSINESS_CODE,
        singleUse: true,
        enableBank: 'ALL',
        city: 'Santa Cruz',
        branchOffice: 'toas',
        teller: '1',
        publicToken: envs.BCP_PUBLIC_TOKEN,
        expiration: dto.expiration,
        collectors: dto.collectors,
      };

      const response = await client.post<QrGenerateResponse>(
        '/Web_ApiQr/api/v4/Qr/Generated',
        requestBody,
        { headers, signal: controller.signal },
      );

      const responseData = response.data;

      if (responseData?.state !== '00') {
        throw new BcpQrError(
          responseData?.state ?? '99',
          responseData?.message ?? 'Respuesta inválida del BCP',
          responseData,
        );
      }

      return responseData;
    } catch (error: unknown) {
      //! antes este catch también atrapaba el error de arriba y lo pisaba con un '99' genérico
      if (error instanceof BcpQrError) throw error;

      if (axios.isCancel(error)) {
        throw new BcpQrError(
          '98',
          'Timeout - solicitud cancelada',
          'BCP no respondió dentro del tiempo permitido',
        );
      }

      if (axios.isAxiosError<{ state?: string; message?: string }>(error)) {
        const data = error.response?.data;
        if (data) {
          throw new BcpQrError(
            data.state || '99',
            data.message || 'Error general',
            data,
          );
        }
      }

      throw new BcpQrError(
        '99',
        'Error de comunicación',
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      clearTimeout(timeout);
    }
  }
}
