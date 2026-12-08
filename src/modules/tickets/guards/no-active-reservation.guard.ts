// Nest framework
import {
  CanActivate,
  Injectable,
  ExecutionContext,
  ConflictException,
  UnauthorizedException,
} from '@nestjs/common';

// Librerías externas
import { DataSource } from 'typeorm';

// Entidades
import { Customer } from 'src/modules/customers/entities/customer.entity';

// Servicios / helpers
import { findActiveReservation } from '../helpers/active-reservation.helper';

//! una reserva activa por customer. Es solo el chequeo rápido: corre fuera de la transacción de
//! compra, así que TicketsInAppService.create lo repite con el customer bloqueado
@Injectable()
export class NoActiveReservationGuard implements CanActivate {
  constructor(private readonly dataSource: DataSource) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<{ user?: Customer }>();
    const customer = request.user;

    if (!customer) {
      throw new UnauthorizedException('Customer not found');
    }

    const existingReservation = await findActiveReservation(
      this.dataSource.manager,
      customer.id,
    );

    if (existingReservation) {
      throw new ConflictException('You already have an active reservation');
    }

    return true;
  }
}
