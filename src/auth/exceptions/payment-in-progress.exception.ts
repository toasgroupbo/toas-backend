import { ConflictException } from '@nestjs/common';

//! 409 con error = PAYMENT_IN_PROGRESS al pagar un viaje que ya tiene un pago a owner.
//! Trae transactionId y transactionStatus: con PROCESSED el front ofrece "Reintentar autorización"
//! (POST /transactions/authorize/:transactionId), que no se puede armar desde el listado
//! porque el viaje recién se vincula con su transacción al autorizarse
export class PaymentInProgressException extends ConflictException {
  constructor(
    travelId: number,
    transactionId: number,
    transactionStatus: string,
  ) {
    super({
      statusCode: 409,
      error: 'PAYMENT_IN_PROGRESS',
      message: `Travel ${travelId} already has a payment in progress or completed (transaction ${transactionId}, ${transactionStatus})`,
      transactionId,
      transactionStatus,
    });
  }
}
