import { BadRequestException } from '@nestjs/common';

//! 400 con código propio: la app muestra el texto de requisitos para menores de edad.
//! Ningún pasajero del ticket tiene 18 años o más a la fecha de salida del viaje
export class AdultPassengerRequiredException extends BadRequestException {
  constructor() {
    super({
      statusCode: 400,
      error: 'ADULT_PASSENGER_REQUIRED',
      message:
        'At least one passenger must be of legal age on the departure date',
    });
  }
}
