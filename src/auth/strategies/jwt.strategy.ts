import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import type { Request } from 'express';

import { envs } from '../../config/environments/environments';

import { LoginType } from '../../common/enums/login-type.enum';
import { IJwtPayload } from '../interfaces/jwt-payload.interface';

import { UsersService } from '../../modules/users/users.service';
import { CustomersService } from '../../modules/customers/customers.service';

//! los decorators GetUser/GetCustomer/GetPrincipal leen req.userType
type AuthRequest = Request & { userType?: LoginType };

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private readonly userService: UsersService,
    private readonly customerService: CustomersService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKey: envs.JWT_SECRET,
      passReqToCallback: true,
    });
  }

  async validate(req: AuthRequest, jwtPayload: IJwtPayload) {
    const { id, type } = jwtPayload;

    const token = ExtractJwt.fromAuthHeaderAsBearerToken()(req);

    //! invitado: sin fila en BD ni sesión única (cada invitado tiene su propio token).
    //! solo pasa por los endpoints con CustomerOrGuestGuard; el resto lo rechaza
    if (type === LoginType.guest) {
      req.userType = type;
      return { isGuest: true };
    }

    if (type === LoginType.user) {
      //! findOneForLogin lanza 404 si el user fue deshabilitado o borrado: tiene que ser 401 para
      //! que el front lo mande al login (antes recibía 404 en cada pedido y quedaba trabado)
      const userForLogin = await this.userService
        .findOneForLogin(id)
        .catch((error: unknown) => {
          if (error instanceof NotFoundException) return null;
          throw error;
        });
      if (!userForLogin)
        throw new UnauthorizedException('Token inválido (user)');

      if (userForLogin.sessionToken !== token) {
        throw new UnauthorizedException(
          'Session expired. You are logged in on another device.',
        );
      }

      const fullUser = await this.userService.findOne(id);
      req.userType = type;

      return fullUser;
    }

    if (type === LoginType.customer) {
      const customer = await this.customerService
        .findOneForLogin(id)
        .catch((error: unknown) => {
          if (error instanceof NotFoundException) return null;
          throw error;
        });
      if (!customer)
        throw new UnauthorizedException('Token inválido (customer)');
      if (customer.sessionToken !== token) {
        throw new UnauthorizedException(
          'Session expired. You are logged in on another device.',
        );
      }

      const fullCustomer = await this.customerService.findOne(id);
      req.userType = type;

      return fullCustomer;
    }

    throw new UnauthorizedException('Unrecognized type');
  }
}
