import {
  ExecutionContext,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';

import { LoginType } from 'src/common/enums';

import { AuthRequest } from '../interfaces';

export const GetUser = createParamDecorator(
  (data: string, cxt: ExecutionContext) => {
    const req = cxt.switchToHttp().getRequest<AuthRequest>();

    const user = req.user;
    const userType = req.userType;

    if (!user)
      throw new UnauthorizedException('User or Customer not found (request)');

    if (userType !== LoginType.user) {
      throw new UnauthorizedException('You need to be a user');
    }

    return user;
  },
);
