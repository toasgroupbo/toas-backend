// Nest framework
import {
  ExecutionContext,
  createParamDecorator,
  UnauthorizedException,
} from '@nestjs/common';

// Tipos (interfaces + enums)
import { LoginType } from 'src/common/enums';

// Entidades
import { User } from 'src/modules/users/entities/user.entity';
import { Customer } from 'src/modules/customers/entities/customer.entity';

// Servicios / helpers
import { GuestNotAllowedException } from '../exceptions/guest-not-allowed.exception';

export type Principal =
  | { type: LoginType.customer; customer: Customer }
  | { type: LoginType.user; user: User };

//! para endpoints que usan tanto la app (customer) como el panel (user) y tienen que
//! saber quién llama para chequear a quién pertenece el recurso. El invitado no entra
export const GetPrincipal = createParamDecorator(
  (data: unknown, ctx: ExecutionContext): Principal => {
    const req = ctx
      .switchToHttp()
      .getRequest<{ user?: User | Customer; userType?: LoginType }>();

    if (req.userType === LoginType.guest) {
      throw new GuestNotAllowedException();
    }

    if (!req.user) {
      throw new UnauthorizedException('User or Customer not found (request)');
    }

    if (req.userType === LoginType.customer) {
      return { type: LoginType.customer, customer: req.user as Customer };
    }

    if (req.userType === LoginType.user) {
      return { type: LoginType.user, user: req.user as User };
    }

    throw new UnauthorizedException('Unrecognized type');
  },
);
