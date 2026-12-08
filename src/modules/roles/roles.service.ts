// Nest framework
import {
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

// Librerías externas
import { DataSource, In, Repository } from 'typeorm';

// Tipos (interfaces + enums)
import { StaticRoles } from 'src/auth/enums';

// DTOs
import { CreateRoleDto, UpdateRoleDto } from './dto';

// Entidades
import { Rol } from './entities/rol.entity';
import { Permission } from './entities/permission.entity';
import { User } from '../users/entities/user.entity';

// Servicios / helpers
import { handleDBExceptions } from 'src/common/helpers/handleDBExceptions';

@Injectable()
export class RolesService {
  constructor(
    @InjectRepository(Rol)
    private readonly rolRepository: Repository<Rol>,

    @InjectRepository(Permission)
    private readonly permissionsRepository: Repository<Permission>,

    private readonly dataSource: DataSource,
  ) {}

  //? ============================================================================================== */
  //?                                        Create                                                  */
  //? ============================================================================================== */

  async create(createRoleDto: CreateRoleDto) {
    try {
      const { permissions = [], ...data } = createRoleDto;

      const newRole = this.rolRepository.create({
        ...data,
        permissions: permissions.map((permission) =>
          this.permissionsRepository.create(permission),
        ),
      });

      return await this.rolRepository.save(newRole);
    } catch (error) {
      handleDBExceptions(error);
    }
  }

  //? ============================================================================================== */
  //?                                        FindAll                                                 */
  //? ============================================================================================== */

  async findAll() {
    const roles = await this.rolRepository.find({
      where: { isStatic: false },
      relations: { permissions: true },
    });
    return roles;
  }

  //? ============================================================================================== */
  //?                               FindAll_Cashiers                                                 */
  //? ============================================================================================== */

  async findAllCashiers() {
    const roles = await this.rolRepository.find({
      where: {
        name: In([
          StaticRoles.CASHIER,
          //StaticRoles.CASHIER_OWNER,
          StaticRoles.CASHIER_SELLER,
        ]),
      },
      relations: { permissions: true },
    });

    return roles;
  }

  //? ============================================================================================== */
  //?                                        FindOne                                                 */
  //? ============================================================================================== */

  async findOne(id: number) {
    const role = await this.rolRepository.findOne({
      where: { id },
      relations: { permissions: true },
    });

    if (!role) {
      throw new NotFoundException(`Role not found`);
    }

    return role;
  }

  //? ============================================================================================== */
  //?                                  FindOnebyName                                                 */
  //? ============================================================================================== */

  async findOneByName(name: string) {
    const role = await this.rolRepository.findOne({
      where: { name },
    });

    if (!role) {
      throw new NotFoundException(`Role not found`);
    }
    return role;
  }

  //? ============================================================================================== */
  //?                                        Update                                                  */
  //? ============================================================================================== */

  //! los permisos se reemplazan SOLO si viene `permissions` ([] los vacía a propósito). Antes un PATCH
  //! con solo el nombre dejaba el rol sin permisos y sus usuarios perdían el acceso
  async update(id: number, updateRoleDto: UpdateRoleDto) {
    const { permissions, ...toUpdate } = updateRoleDto;

    const rol = await this.rolRepository.preload({
      id,
      ...toUpdate,
    });

    if (!rol) throw new NotFoundException('Role not found');

    //! Validar si el rol es estático
    if (rol.isStatic) {
      throw new ConflictException('The Role is immutable');
    }

    try {
      await this.dataSource.transaction(async (manager) => {
        if (permissions !== undefined) {
          await manager.delete(Permission, { rol: { id } });
          rol.permissions = permissions.map((permission) =>
            manager.create(Permission, permission),
          );
        }

        await manager.save(rol);
      });

      return await this.findOne(rol.id);
    } catch (error) {
      handleDBExceptions(error);
    }
  }

  //? ============================================================================================== */
  //?                                        Delete                                                  */
  //? ============================================================================================== */

  //! deshabilita a sus usuarios y lo borra (soft). Se renombra para liberar el nombre (unique): antes
  //! no se podía volver a crear un rol con el nombre de uno borrado (409)
  async remove(id: number) {
    const rol = await this.rolRepository.findOne({
      where: { id },
      relations: {
        users: true,
      },
    });

    if (!rol) throw new NotFoundException('Role not found');

    if (rol.isStatic) {
      throw new ConflictException('The Role is immutable');
    }

    await this.dataSource.transaction(async (manager) => {
      if (rol.users?.length) {
        const rolUserIds = rol.users.map((u) => u.id);
        await manager.update(User, { id: In(rolUserIds) }, { enabled: false });
      }

      await manager.update(Rol, rol.id, {
        name: `${rol.name} [deleted ${rol.id}]`,
      });
      await manager.softDelete(Rol, rol.id);
    });

    return { deleted: rol, message: 'Rol deleted successfully' };
  }
}
