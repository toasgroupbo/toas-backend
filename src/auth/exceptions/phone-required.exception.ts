import { BadRequestException } from '@nestjs/common';

//! 400 con código propio: la app pide el teléfono de contacto y reintenta la compra con contactPhone
export class PhoneRequiredException extends BadRequestException {
  constructor() {
    super({
      statusCode: 400,
      error: 'PHONE_REQUIRED',
      message: 'A contact phone is required to buy a ticket',
    });
  }
}
