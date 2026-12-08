// Nest framework
import {
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

// Librerías externas
import { In, DataSource, Repository, FindOptionsRelations } from 'typeorm';
import * as bcrypt from 'bcrypt';

// Tipos (interfaces + enums)
import { StaticRoles } from 'src/auth/enums';

// DTOs
import { CreateOwnerDto, UpdateOwnerDto } from './dto';

// Entidades
import { Owner } from './entities/owner.entity';
import { Rol } from '../roles/entities/rol.entity';
import { User } from '../users/entities/user.entity';
import { CompanyOwner } from '../companies/entities/company-owners.entity';
import { BankAccount } from '../bank-accounts/entities/bank-account.entity';

// Servicios / helpers
import { handleDBExceptions } from 'src/common/helpers/handleDBExceptions';
import { TwoFactorRequiredException } from 'src/auth/exceptions/two-factor-required.exception';
import { UsersService } from '../users/users.service';
import { assertCompleteBankAccount } from '../bank-accounts/helpers/assert-complete-bank-account';

@Injectable()
export class OwnersService {
  constructor(
    @InjectRepository(Owner)
    private readonly ownerRepository: Repository<Owner>,

    private readonly usersService: UsersService,

    private readonly dataSource: DataSource,
  ) {}

  //? ============================================================================================== */
  //?                                        Create                                                  */
  //? ============================================================================================== */

  //! crea el dueño en esta empresa con su usuario (rol CASHIER_OWNER), o reactiva uno deshabilitado
  //! con el mismo CI. Antes reactivar daba siempre 500 (la cuenta bancaria no se cargaba) y el usuario
  //! del dueño quedaba deshabilitado
  async create(dto: CreateOwnerDto, companyId: number) {
    const { bankAccount, ci, email, password, ...data } = dto;

    try {
      return await this.dataSource.transaction(async (manager) => {
        const role = await manager.findOne(Rol, {
          where: { name: StaticRoles.CASHIER_OWNER },
        });

        if (!role) {
          throw new NotFoundException('Role not found');
        }

        //! Buscar owner existente en ESTA empresa (scoped por companyId)
        let owner = await manager.findOne(Owner, {
          where: {
            ci,
            companyOwner: { company: { id: companyId } },
          },
          relations: {
            bankAccount: true,
            companyOwner: { company: true },
            users: { company: true },
          },
        });

        if (owner?.enabled) {
          throw new ConflictException(
            'Owner with this CI already exists in this company',
          );
        }

        if (owner) {
          //! Owner deshabilitado en esta empresa → reactivar con los datos nuevos
          owner.enabled = true;
          Object.assign(owner, data);
          owner.bankAccount = owner.bankAccount
            ? Object.assign(owner.bankAccount, bankAccount)
            : manager.create(BankAccount, bankAccount);
          await manager.save(owner);

          await manager.update(
            CompanyOwner,
            { owner: { id: owner.id }, company: { id: companyId } },
            { enabled: true },
          );
        } else {
          //! Crear nuevo owner para esta empresa
          owner = await manager.save(
            manager.create(Owner, { ...data, ci, bankAccount }),
          );

          await manager.save(
            manager.create(CompanyOwner, {
              owner,
              company: { id: companyId },
            }),
          );
        }

        const existingUser = owner.users?.find(
          (u) => u.company?.id === companyId,
        );

        //! Validar email globalmente (salvo que sea el del mismo usuario que se reactiva)
        const emailOwner = await manager.findOne(User, {
          where: { email },
          select: { id: true },
        });

        if (emailOwner && emailOwner.id !== existingUser?.id) {
          throw new ConflictException('Email already in use');
        }

        if (existingUser) {
          //! reactivar el usuario con el email y la contraseña del formulario. update() no corre
          //! @BeforeInsert: el hash se hace acá. sessionToken null cierra sesiones viejas
          await manager.update(User, existingUser.id, {
            email,
            password: await bcrypt.hash(password, 10),
            fullName: data.name,
            phone: data.phone,
            ci,
            enabled: true,
            sessionToken: null,
          });
        } else {
          //! @BeforeInsert hashea la contraseña
          await manager.save(
            manager.create(User, {
              email,
              password,
              fullName: data.name,
              ci,
              phone: data.phone,
              rol: role,
              owner,
              company: { id: companyId },
            }),
          );
        }

        //! sin users: los cargados para reactivar tienen los datos viejos
        const { users: _, ...ownerData } = owner;
        return ownerData;
      });
    } catch (error) {
      handleDBExceptions(error);
    }
  }

  //? ============================================================================================== */
  //?                                        FindAll                                                 */
  //? ============================================================================================== */

  async findAll(companyId: number, enabled: boolean = true) {
    const owners = await this.ownerRepository.find({
      where: {
        enabled,
        //! El filtro en companyOwner usa INNER JOIN: si un owner deshabilitado
        //! no tiene un companyOwner con enabled=false para esta company
        //! (inconsistencia de datos), no aparecerá en el resultado.
        companyOwner: {
          company: { id: companyId },
          enabled,
        },
      },
      relations: {
        bankAccount: true,
        users: true,
        buses: true,
        companyOwner: { company: true },
      },
    });

    return owners;
  }

  //? ============================================================================================== */
  //?                                        FindOne                                                 */
  //? ============================================================================================== */

  //! detalle del panel: incluye los buses con sus viajes (no se recorta por si el front los muestra)
  async findOne(id: number, companyId: number) {
    return this.findOwnerOfCompany(id, companyId, {
      users: true,
      companyOwner: { company: true },
      buses: { company: true, busType: true, travels: true },
      bankAccount: true,
    });
  }

  //* ============================================================================================== */

  private async findOwnerOfCompany(
    id: number,
    companyId: number,
    relations: FindOptionsRelations<Owner>,
  ) {
    const owner = await this.ownerRepository.findOne({
      where: {
        id,
        enabled: true,
        companyOwner: { company: { id: companyId }, enabled: true },
      },
      relations,
    });

    if (!owner) {
      throw new NotFoundException('Owner not found');
    }

    return owner;
  }

  //? ============================================================================================== */
  //?                                        Update                                                  */
  //? ============================================================================================== */

  //! la cuenta bancaria es a donde Tranet le paga al dueño: cambiarla pide 2FA activo y la contraseña
  //! de quien edita (como editar usuarios). Nombre, CI, teléfono y email se copian también a su usuario
  //! de esta empresa (antes el email se descartaba sin avisar: el owner no tiene esa columna)
  async update(
    id: number,
    dto: UpdateOwnerDto,
    companyId: number,
    actor: User,
  ) {
    const { bankAccount, currentPassword, email, ...rest } = dto;

    if (bankAccount) {
      if (!actor.isTwoFactorEnabled) throw new TwoFactorRequiredException();
      await this.usersService.verifyPassword(actor.id, currentPassword ?? '');
    }

    const owner = await this.findOwnerOfCompany(id, companyId, {
      bankAccount: true,
      users: { company: true },
    });

    //! sin cuenta todavía: se crea, y tiene que venir completa (antes se ignoraba sin avisar)
    if (bankAccount && !owner.bankAccount) {
      await assertCompleteBankAccount(bankAccount, 'owner');
    }

    try {
      return await this.dataSource.transaction(async (manager) => {
        Object.assign(owner, rest);

        if (bankAccount) {
          owner.bankAccount = owner.bankAccount
            ? Object.assign(owner.bankAccount, bankAccount)
            : manager.create(BankAccount, bankAccount);
        }

        await manager.save(owner);

        const user = owner.users?.find((u) => u.company?.id === companyId);
        const userChanges = this.definedOnly({
          email,
          fullName: rest.name,
          ci: rest.ci,
          phone: rest.phone,
        });

        if (user && Object.keys(userChanges).length) {
          await manager.update(User, user.id, userChanges);
          Object.assign(user, userChanges);
        }

        return owner;
      });
    } catch (error) {
      handleDBExceptions(error);
    }
  }

  //* ============================================================================================== */

  private definedOnly<T extends object>(values: T): Partial<T> {
    return Object.fromEntries(
      Object.entries(values).filter(([, value]) => value !== undefined),
    ) as Partial<T>;
  }

  //? ============================================================================================== */
  //?                                        Delete                                                  */
  //? ============================================================================================== */

  async remove(id: number, companyId: number) {
    const owner = await this.findOwnerOfCompany(id, companyId, {
      users: true,
      buses: { company: true },
      bankAccount: true,
    });

    const hasEnabledBuses = owner.buses.some(
      (bus) => bus.enabled && bus.company?.id === companyId,
    );

    if (hasEnabledBuses) {
      throw new BadRequestException(
        'No se puede deshabilitar el propietario porque tiene buses habilitados en esta empresa',
      );
    }

    try {
      await this.dataSource.transaction(async (manager) => {
        //! Deshabilitar relación OwnerCompany
        await manager.update(
          CompanyOwner,
          {
            owner: { id },
            company: { id: companyId },
            enabled: true,
          },
          {
            enabled: false,
          },
        );

        //! Deshabilitar users del owner
        if (owner.users?.length) {
          const ownerUserIds = owner.users.map((u) => u.id);
          await manager.update(
            User,
            { id: In(ownerUserIds) },
            { enabled: false },
          );
        }

        //! Deshabilitar owner
        await manager.update(Owner, { id: owner.id }, { enabled: false });
      });

      //! sin buses: antes la respuesta traía todos los viajes de cada bus
      const { buses: _, ...ownerData } = owner;

      return {
        message: 'Owner Disabled',
        disabled: { ...ownerData, enabled: false },
      };
    } catch (error) {
      handleDBExceptions(error);
    }
  }
}
