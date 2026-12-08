import { BadRequestException } from '@nestjs/common';

//! 400 con error = PAYMENT_AUTHORIZATION_FAILED: el lote se creó en el banco pero no se autorizó.
//! La transacción queda PROCESSED y transactionId sirve para reintentar con
//! POST /transactions/authorize/:transactionId
export class PaymentAuthorizationFailedException extends BadRequestException {
  constructor(transactionId: number, bankMessage: string) {
    super({
      statusCode: 400,
      error: 'PAYMENT_AUTHORIZATION_FAILED',
      message: bankMessage,
      transactionId,
    });
  }
}
