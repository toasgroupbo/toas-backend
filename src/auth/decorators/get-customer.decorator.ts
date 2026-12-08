import {
  ExecutionContext,
  createParamDecorator,
  UnauthorizedException,
} from '@nestjs/common';

import { LoginType } from 'src/common/enums';
import { GuestNotAllowedException } from '../exceptions/guest-not-allowed.exception';

import { AuthRequest } from '../interfaces';
import { Customer } from 'src/modules/customers/entities/customer.entity';

export const GetCustomer = createParamDecorator(
  (data: unknown, ctx: ExecutionContext) => {
    const req = ctx.switchToHttp().getRequest<AuthRequest<Customer>>();

    const customer = req.user;
    const userType = req.userType;

    if (userType === LoginType.guest) {
      throw new GuestNotAllowedException();
    }

    if (!customer) {
      throw new UnauthorizedException('customer not found (request)');
    }

    if (userType !== LoginType.customer) {
      throw new UnauthorizedException('You need to be a customer');
    }

    return customer;
  },
);

/* export const GetCustomer = createParamDecorator(
  (data: string, cxt: ExecutionContext) => {
    const req = cxt.switchToHttp().getRequest();
    const customer: Customer = req.user;

    if (!customer)
      throw new UnauthorizedException('Customer not found (request)');

    if (!(customer instanceof Customer)) {
      throw new UnauthorizedException('You need to be a customer');
    }

    return customer;
  },
); */
