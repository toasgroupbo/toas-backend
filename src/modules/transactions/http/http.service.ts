// Nest framework
import { Injectable } from '@nestjs/common';

// Librerías externas
import axios from 'axios';

// Tipos (interfaces + enums)
import { ResponseBCP } from '../interfaces/response-bcp.interface';

// Constantes
import { envs } from 'src/config/environments/environments';

//! el H2H corta a los 45 s aunque axios espere 60
const REQUEST_TIMEOUT_MS = 45000;

interface EncryptedRequest {
  data: string;
  signature: string;
}

//! errores de red en los que el pedido seguro NO salió (no hay conexión con el servidor del banco)
const NOT_SENT_ERROR_CODES = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ERR_INVALID_URL',
]);

//! error de comunicación con el H2H: '98' = timeout nuestro, '99' = sin respuesta,
//! otro = el que mandó el banco. Antes se lanzaba un objeto plano ({ state, message, details }).
//! outcomeUnknown: el pedido pudo haber llegado al banco (timeout, conexión cortada a mitad):
//! no se sabe si el banco lo procesó
export class H2hError extends Error {
  constructor(
    public readonly state: string,
    message: string,
    public readonly details?: unknown,
    public readonly outcomeUnknown = true,
  ) {
    super(message);
    this.name = 'H2hError';
  }
}

@Injectable()
export class HttpService {
  private readonly axiosInstance = axios.create({
    baseURL: envs.H2H_BASEURL,
    validateStatus: () => true,
    maxBodyLength: Infinity,
    maxContentLength: Infinity,
    transitional: {
      clarifyTimeoutError: true,
    },
    timeout: 60000,
  });

  //? ============================================================================================== ?/
  //?                                 ProcessMultiple                                                ?/
  //? ============================================================================================== ?/

  processMultiple(request: EncryptedRequest): Promise<ResponseBCP> {
    return this.post('/ProcessMultiple', request);
  }

  //? ============================================================================================== ?/
  //?                                 AuthorizedBatch                                                ?/
  //? ============================================================================================== ?/

  authorizedBatch(request: EncryptedRequest): Promise<ResponseBCP> {
    return this.post('/AuthorizedBatch', request);
  }

  //? ============================================================================================== ?/
  //?                                  GetBatchDetail                                                ?/
  //? ============================================================================================== ?/

  getBatchDetail(request: EncryptedRequest): Promise<ResponseBCP> {
    return this.post('/GetBatchDetail', request);
  }

  //? ============================================================================================== ?/

  private async post(
    path: string,
    request: EncryptedRequest,
  ): Promise<ResponseBCP> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    const base64Auth = Buffer.from(
      `${envs.H2H_USERNAME}:${envs.H2H_PASSWORD}`,
    ).toString('base64');

    try {
      const response = await this.axiosInstance.post<ResponseBCP>(
        path,
        {
          companyId: envs.H2H_COMPANYID,
          data: request.data,
          signature: request.signature,
        },
        {
          headers: { Authorization: `Basic ${base64Auth}` },
          signal: controller.signal,
        },
      );

      return response.data;
    } catch (error: unknown) {
      throw this.toH2hError(error);
    } finally {
      clearTimeout(timeout);
    }
  }

  //? ============================================================================================== ?/

  private toH2hError(error: unknown): H2hError {
    if (axios.isCancel(error)) {
      return new H2hError(
        '98',
        'Timeout - solicitud cancelada',
        'BCP no respondió dentro del tiempo permitido',
      );
    }

    if (axios.isAxiosError<{ state?: string; message?: string }>(error)) {
      const data = error.response?.data;
      if (data) {
        //! el banco contestó con un error: resultado conocido
        return new H2hError(
          data.state || '99',
          data.message || 'Error general',
          data,
          false,
        );
      }

      if (error.code && NOT_SENT_ERROR_CODES.has(error.code)) {
        return new H2hError(
          '99',
          'Error de comunicación',
          `${error.code}: ${error.message}`,
          false,
        );
      }
    }

    return new H2hError(
      '99',
      'Error de comunicación',
      error instanceof Error ? error.message : String(error),
    );
  }
}
