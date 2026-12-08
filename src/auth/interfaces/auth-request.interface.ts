// Librerías externas
import { Request } from 'express';

// Tipos (interfaces + enums)
import { LoginType } from 'src/common/enums';

// Entidades
import { User } from 'src/modules/users/entities/user.entity';

//! request después de JwtStrategy: `user` es el User o el Customer cargado de la BD (undefined para
//! invitados) y `userType` dice cuál de los dos es
export type AuthRequest<TUser = User> = Omit<Request, 'user'> & {
  user?: TUser;
  userType?: LoginType;
};
