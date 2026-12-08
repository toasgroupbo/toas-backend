import { BadRequestException } from '@nestjs/common';

//! 400 con error = PAYMENT_RESULT_UNKNOWN: el banco no contestó (timeout o conexión cortada) y el lote
//! pudo haberse creado igual. La transacción queda PENDING y bloquea un pago nuevo del viaje hasta que
//! alguien revise Cismart y la descarte con POST /transactions/:transactionId/discard
export class PaymentResultUnknownException extends BadRequestException {
  constructor(transactionId: number, detail: string) {
    super({
      statusCode: 400,
      error: 'PAYMENT_RESULT_UNKNOWN',
      message: `The bank did not answer, the payment may have been created: check Cismart before retrying (${detail})`,
      transactionId,
    });
  }
}
