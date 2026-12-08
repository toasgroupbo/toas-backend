// Nest framework
import {
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

// Librerías externas
import { In, Not, Repository, EntityManager } from 'typeorm';
import * as bcrypt from 'bcrypt';

// Tipos (interfaces + enums)
import { StaticRoles } from 'src/auth/enums/roles.enum';
import { TravelStatus } from '../travels/enums';

// DTOs
import {
  CreateUserDto,
  UpdateUserDto,
  CreateUserAdminDto,
  CurrentPasswordDto,
  UpdateUserOfficeDto,
  CreateUserCashierDto,
  UpdateUserPasswordDto,
  UpdateMyProfileDto,
  UpdateMyPasswordDto,
} from './dto';

// Entidades
import { User } from './entities/user.entity';
import { Office } from '../offices/entities/office.entity';
import { Travel } from '../travels/entities/travel.entity';

// Servicios / helpers
import { handleDBExceptions } from 'src/common/helpers/handleDBExceptions';
import { InvalidPasswordException } from 'src/auth/exceptions/invalid-password.exception';
import { RolesService } from '../roles/roles.service';

//! roles que se manejan como cajeros (crear, editar, cambiar de oficina, listar). También los usa
//! el reporte de ventas por cajero (reports.service)
export const CASHIER_ROLES: StaticRoles[] = [
  StaticRoles.CASHIER,
  StaticRoles.CASHIER_SELLER,
  //StaticRoles.CASHIER_OWNER,
];

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly rolService: RolesService,
  ) {}

  //? ============================================================================================== */
  //?                                        Create                                                  */
  //? ============================================================================================== */

  async createAdmin(dto: CreateUserDto) {
    //! busqueda del rol de Super-Admin
    const rol = await this.rolService.findOneByName(StaticRoles.SUPER_ADMIN);
    if (!rol) {
      throw new NotFoundException('Role Super-User not found');
    }

    try {
      const newUser = this.userRepository.create({
        ...dto,
        rol,
      });
      return this.withoutPassword(await this.userRepository.save(newUser));
    } catch (error) {
      handleDBExceptions(error);
    }
  }

  //? ============================================================================================== */

  async createAppAdmin(dto: CreateUserAdminDto) {
    //! solo roles personalizados: los admins de empresa se crean con su empresa (companies),
    //! y un rol fijo sin empresa u oficina deja al user en un estado inválido
    const rol = await this.rolService.findOne(dto.rol);
    if (rol.isStatic) {
      throw new ConflictException('Cannot assign a static role');
    }

    try {
      const newUser = this.userRepository.create({
        ...dto,
        rol: { id: dto.rol },
      });
      return this.withoutPassword(await this.userRepository.save(newUser));
    } catch (error) {
      handleDBExceptions(error);
    }
  }

  //? ============================================================================================== */

  async createCashier(dto: CreateUserCashierDto, companyId: number) {
    const { officeId, cashierRol: rolId, ...data } = dto;

    const office = await this.userRepository.manager.findOne(Office, {
      where: { id: officeId, company: { id: companyId }, enabled: true },
    });
    if (!office) throw new NotFoundException('Office not found or disabled');

    const rol = await this.rolService.findOne(rolId);

    if (!CASHIER_ROLES.includes(rol.name as StaticRoles)) {
      throw new BadRequestException('Invalid role. Must be a cashier role');
    }

    try {
      return await this.userRepository.manager.transaction(async (manager) => {
        if ((rol.name as StaticRoles) === StaticRoles.CASHIER) {
          await this.assertNoMainCashier(manager, officeId);
        }

        const newCashier = manager.create(User, {
          ...data,
          rol,
          office: { id: officeId },
          company: { id: companyId },
        });
        return this.withoutPassword(await manager.save(newCashier));
      });
    } catch (error) {
      handleDBExceptions(error);
    }
  }

  //? ============================================================================================== */
  //?                                        FindAll                                                 */
  //? ============================================================================================== */

  async findAll() {
    const users = await this.userRepository.find({
      where: { rol: { isStatic: false }, enabled: true },
      relations: { rol: true, office: true, company: true },
    });
    return users;
  }

  //? ============================================================================================== */

  async findAllCashiers(companyId: number, enabled: boolean = true) {
    const cashiers = await this.userRepository.find({
      where: {
        company: { id: companyId },
        enabled,
        rol: { name: In(CASHIER_ROLES) },
      },
      relations: { rol: true, office: true, company: true },
    });

    return cashiers;
  }

  //? ============================================================================================== */
  //?                                        FindOne                                                 */
  //? ============================================================================================== */

  async findOne(id: number) {
    const user = await this.userRepository.findOne({
      where: { id, enabled: true },
      relations: { rol: true, office: { company: true }, company: true },
    });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  //? ============================================================================================== */

  async findOneForLogin(id: number) {
    const user = await this.userRepository.findOne({
      where: { id, enabled: true },
      relations: { rol: true },
      select: {
        id: true,
        sessionToken: true,
        rol: true,
      },
    });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  //? ============================================================================================== */

  //! solo cajeros: sin el filtro de rol, un admin de empresa podía ver y editar a otro admin
  //! de su empresa desde los endpoints de cajeros
  async findOneCashier(id: number, companyId: number) {
    const cashier = await this.userRepository.findOne({
      where: {
        id,
        enabled: true,
        company: { id: companyId },
        rol: { name: In(CASHIER_ROLES) },
      },
      relations: { rol: true, office: true, company: true },
    });
    if (!cashier) throw new NotFoundException('Cashier not found');
    return cashier;
  }

  //? ============================================================================================== */

  async findById(id: number) {
    const user = await this.userRepository.findOne({
      where: { id, enabled: true },
      relations: { rol: true, company: true },
    });
    return user;
  }

  //? ============================================================================================== */
  //?                                     FindOneByEmail                                             */
  //? ============================================================================================== */

  async findOneByEmail(email: string): Promise<User> {
    const user = await this.loginUserQuery()
      .addSelect('user.password')
      .where('user.email = :email', { email })
      .andWhere('user.enabled = true')
      .getOne();

    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  //? ============================================================================================== */
  //?                               FindOneByIdWithTwoFactor                                         */
  //? ============================================================================================== */

  //! mismo shape que el login + el secreto TOTP (para el segundo paso del login y activar/desactivar 2FA)
  async findOneByIdWithTwoFactor(id: number): Promise<User> {
    const user = await this.loginUserQuery()
      .addSelect('user.twoFactorSecret')
      .where('user.id = :id', { id })
      .andWhere('user.enabled = true')
      .getOne();

    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  //* ============================================================================================== */

  private loginUserQuery() {
    return this.userRepository
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.rol', 'rol')
      .leftJoinAndSelect('rol.permissions', 'permissions')
      .leftJoinAndSelect('user.company', 'company')
      .leftJoinAndSelect('user.office', 'office')
      .leftJoinAndSelect('office.place', 'place')
      .select([
        'user.id',
        'user.ci',
        'user.email',
        'user.fullName',
        'user.phone',
        'user.isTwoFactorEnabled',
        'rol.id',
        'rol.name',
        'rol.isStatic',
        'permissions.resourse',
        'permissions.permissions',
        'company.id',
        'company.name',
        'office.id',
        'place.id',
      ]);
  }

  //? ============================================================================================== */
  //?                                        Update                                                  */
  //? ============================================================================================== */

  async update(id: number, actorId: number, dto: UpdateUserDto) {
    const { currentPassword, ...data } = dto;
    await this.verifyPassword(actorId, currentPassword);

    try {
      const { rol: rolId, ...fields } = data;
      const user = await this.findOne(id);

      if (rolId) {
        const rol = await this.rolService.findOne(rolId);

        const staticRoles: StaticRoles[] = [
          StaticRoles.SUPER_ADMIN,
          StaticRoles.COMPANY_ADMIN,
          StaticRoles.CASHIER,
          //StaticRoles.CASHIER_OWNER,
          StaticRoles.CASHIER_SELLER,
        ];

        if (staticRoles.includes(rol.name as StaticRoles)) {
          throw new ConflictException('Cannot assign a static role');
        }

        if (staticRoles.includes(user.rol.name as StaticRoles)) {
          throw new ConflictException('The User is Static');
        }

        //! el rol cargado, no el id: antes la respuesta traía `rol` como número
        user.rol = rol;
      }

      Object.assign(user, fields);
      return await this.userRepository.save(user);
    } catch (error) {
      handleDBExceptions(error);
    }
  }

  //? ============================================================================================== */
  //?                              Update_Cashiers                                                   */
  //? ============================================================================================== */

  async updateCashiers(
    id: number,
    companyId: number,
    actorId: number,
    dto: UpdateUserDto,
  ) {
    const { currentPassword, ...data } = dto;
    await this.verifyPassword(actorId, currentPassword);

    try {
      const { rol: rolId, ...fields } = data;
      const cashier = await this.findOneCashier(id, companyId);
      const rol = rolId ? await this.rolService.findOne(rolId) : null;

      if (rol && !CASHIER_ROLES.includes(rol.name as StaticRoles)) {
        throw new BadRequestException('Invalid role. Must be a cashier role');
      }

      return await this.userRepository.manager.transaction(async (manager) => {
        //! pasar a cajero principal: la oficina no puede tener otro
        if (
          rol &&
          (rol.name as StaticRoles) === StaticRoles.CASHIER &&
          cashier.office
        ) {
          await this.assertNoMainCashier(
            manager,
            cashier.office.id,
            cashier.id,
          );
        }

        //! el rol cargado, no el id: antes la respuesta traía `rol` como número
        if (rol) cashier.rol = rol;
        Object.assign(cashier, fields);
        return await manager.save(cashier);
      });
    } catch (error) {
      handleDBExceptions(error);
    }
  }

  //? ============================================================================================== */
  //?                               Update_My_Profile                                                */
  //? ============================================================================================== */

  async updateMyProfile(actorId: number, dto: UpdateMyProfileDto) {
    const { currentPassword, ...data } = dto;
    await this.verifyPassword(actorId, currentPassword);

    try {
      const user = await this.findOne(actorId);

      Object.assign(user, data);
      return await this.userRepository.save(user);
    } catch (error) {
      handleDBExceptions(error);
    }
  }

  //? ============================================================================================== */
  //?                               Update_password                                                  */
  //? ============================================================================================== */

  async updatePassword(
    id: number,
    actorId: number,
    dto: UpdateUserPasswordDto,
  ) {
    await this.verifyPassword(actorId, dto.currentPassword);
    return this.changePassword(id, dto.password);
  }

  //? ============================================================================================== */

  async updateMyPassword(actorId: number, dto: UpdateMyPasswordDto) {
    await this.verifyPassword(actorId, dto.currentPassword);
    return this.changePassword(actorId, dto.newPassword);
  }

  //* ============================================================================================== */

  //! sin confirmar la contraseña actual: también lo usa "Olvidé mi contraseña" (auth.service)
  async changePassword(id: number, password: string) {
    const user = await this.userRepository.findOneBy({ id });
    if (!user) throw new NotFoundException('User not found');

    user.password = await bcrypt.hash(password, 10);
    user.sessionToken = null; //! cierra la sesión del usuario en todos los dispositivos
    await this.userRepository.save(user);

    //! no devolver el user: save() trae el hash de la contraseña nueva
    return { message: 'Password updated successfully' };
  }

  //* ============================================================================================== */

  //! confirma la contraseña de quien hace la acción antes de editar un perfil o una contraseña.
  //! Público: también lo usa el descarte de pagos (transactions)
  async verifyPassword(userId: number, password: string) {
    const user = await this.userRepository.findOne({
      where: { id: userId, enabled: true },
      select: { id: true, password: true },
    });

    if (!user || !(await bcrypt.compare(password, user.password))) {
      throw new InvalidPasswordException();
    }
  }

  //? ============================================================================================== */
  //?                                Reset_Two_Factor                                                */
  //? ============================================================================================== */

  //! para cuando un usuario pierde el celular: el admin le desactiva el 2FA y lo vuelve a configurar.
  //! Quien resetea confirma con su contraseña, como en las demás ediciones sensibles
  async resetTwoFactor(id: number, actorId: number, dto: CurrentPasswordDto) {
    await this.verifyPassword(actorId, dto.currentPassword);

    const { affected } = await this.userRepository.update(
      { id },
      { isTwoFactorEnabled: false, twoFactorSecret: null },
    );
    if (!affected) throw new NotFoundException('User not found');

    return { message: '2FA reset successfully' };
  }

  //? ============================================================================================== */
  //?                                 Update_Office                                                  */
  //? ============================================================================================== */

  //! cajero principal o vendedor; findOneCashier ya responde 404 si no es cajero
  async updateOffice(id: number, dto: UpdateUserOfficeDto, companyId: number) {
    const newOffice = await this.userRepository.manager.findOne(Office, {
      where: { id: dto.NewOfficeId, company: { id: companyId }, enabled: true },
    });
    if (!newOffice) throw new NotFoundException('Office not found or disabled');

    const user = await this.findOneCashier(id, companyId);

    try {
      return await this.userRepository.manager.transaction(async (manager) => {
        //! un cajero principal no puede caer en una oficina que ya tiene uno
        if ((user.rol.name as StaticRoles) === StaticRoles.CASHIER) {
          await this.assertNoMainCashier(manager, newOffice.id, user.id);
        }

        Object.assign(user, {
          office: { id: dto.NewOfficeId },
        });

        return await manager.save(user);
      });
    } catch (error) {
      handleDBExceptions(error);
    }
  }

  //? ============================================================================================== */
  //?                                        Delete                                                  */
  //? ============================================================================================== */

  async remove(id: number) {
    const user = await this.findOne(id);

    const isCashier = CASHIER_ROLES.includes(user.rol.name as StaticRoles);

    if (user.rol.isStatic && !isCashier) {
      throw new ConflictException('The User is Static and cannot be deleted');
    }

    if (isCashier) {
      const hasOpenTravels = await this.userRepository.manager.exists(Travel, {
        where: {
          createdBy: { id: user.id },
          enabled: true,
          travel_status: Not(In([TravelStatus.CLOSED, TravelStatus.REJECTED])),
        },
      });

      if (hasOpenTravels) {
        throw new BadRequestException(
          'No se puede deshabilitar el cajero porque tiene salidas sin cerrar',
        );
      }
    }

    await this.userRepository.update({ id: user.id }, { enabled: false });
    return {
      message: 'User disabled successfully',
      disabled: user,
    };
  }

  //? ============================================================================================== */
  //?                                        Helpers                                                 */
  //? ============================================================================================== */

  //! una oficina tiene un solo cajero principal (CASHIER) habilitado. Bloquea la fila de la oficina
  //! hasta el fin de la transacción: dos altas o movimientos a la vez ya no pasan los dos el chequeo
  private async assertNoMainCashier(
    manager: EntityManager,
    officeId: number,
    excludeUserId?: number,
  ) {
    await manager
      .createQueryBuilder(Office, 'office')
      .setLock('pessimistic_write')
      .where('office.id = :officeId', { officeId })
      .getOne();

    const mainCashierExists = await manager.exists(User, {
      where: {
        office: { id: officeId },
        enabled: true,
        rol: { name: StaticRoles.CASHIER },
        ...(excludeUserId ? { id: Not(excludeUserId) } : {}),
      },
    });

    if (mainCashierExists) {
      throw new ConflictException(
        'Ya existe un cajero principal habilitado en esta oficina',
      );
    }
  }

  //* ============================================================================================== */

  //! después de un save() con contraseña nueva, la entidad trae el hash: nunca devolverlo
  private withoutPassword(user: User) {
    const { password: _, ...userWithoutPassword } = user;
    return userWithoutPassword;
  }
}
