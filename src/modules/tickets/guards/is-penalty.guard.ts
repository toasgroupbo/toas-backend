// Nest framework
import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';

// Entidades
import { Customer } from 'src/modules/customers/entities/customer.entity';

// Servicios / helpers
import { PenaltiesService } from 'src/modules/customers/penalties.service';

@Injectable()
export class IsPenaltyGuard implements CanActivate {
  constructor(private readonly reservationPenaltyService: PenaltiesService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<{ user?: Customer }>();
    const customer = request.user;

    if (!customer) {
      throw new UnauthorizedException('Customer not found');
    }

    await this.reservationPenaltyService.validateReservation(customer);

    return true;
  }
}
