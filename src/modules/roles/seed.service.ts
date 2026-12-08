import { Logger, Injectable, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { ValidPermissions, ValidResourses } from 'src/common/enums';
import { StaticRoles } from 'src/auth/enums/roles.enum';

import { Rol } from '../roles/entities/rol.entity';
import { Permission } from './entities/permission.entity';

@Injectable()
export class SeedService implements OnModuleInit {
  private readonly logger = new Logger(SeedService.name);

  constructor(
    @InjectRepository(Rol)
    private readonly rolRepository: Repository<Rol>,

    @InjectRepository(Permission)
    private readonly permissionRepository: Repository<Permission>,
  ) {}

  // --------------------------------------------------------------------------
  // -- On Module Init
  // --------------------------------------------------------------------------

  async onModuleInit() {
    await this.seedRolesAndPermissions();
  }

  private async seedRolesAndPermissions() {
    const staticRoles = [
      //! SUPER-ADMIN

      {
        name: StaticRoles.SUPER_ADMIN,
        isStatic: true,

        permissions: [
          {
            resourse: ValidResourses.TRANSACTION,
            permissions: [ValidPermissions.PAY, ValidPermissions.READ],
          },

          {
            resourse: ValidResourses.DASHBOARD,
            permissions: [
              ValidPermissions.READ_ADMIN,
              ValidPermissions.READ_COMPANY,
            ],
          },

          {
            resourse: ValidResourses.COMMISSION,
            permissions: [
              ValidPermissions.CREATE_ADMIN,
              ValidPermissions.READ_ADMIN,
              ValidPermissions.READ_COMPANY,
            ],
          },

          {
            resourse: ValidResourses.PAYMENTS,
            permissions: [ValidPermissions.RECHARGE],
          },

          {
            //! READ_ADMIN: Finanzas; READ_COMPANY: Ventas por cajero con ?companyId=X
            resourse: ValidResourses.REPORT,
            permissions: [
              ValidPermissions.READ_ADMIN,
              ValidPermissions.READ_COMPANY,
            ],
          },

          {
            resourse: ValidResourses.ROL,
            permissions: [
              ValidPermissions.CREATE,
              ValidPermissions.READ,
              ValidPermissions.UPDATE,
              ValidPermissions.DELETE,

              ValidPermissions.READ_CASHIERS, //! cashier
            ],
          },

          {
            //! solo PATCH /settings (el GET es público: la app muestra los términos antes del login)
            resourse: ValidResourses.SETTING,
            permissions: [ValidPermissions.UPDATE],
          },

          {
            //! ver vencimientos (READ) y reemplazar los certificados del BCP (UPDATE, con 2FA)
            resourse: ValidResourses.CERTIFICATE,
            permissions: [ValidPermissions.READ, ValidPermissions.UPDATE],
          },

          {
            resourse: ValidResourses.COMPANY,
            permissions: [
              ValidPermissions.CREATE,
              ValidPermissions.READ,
              ValidPermissions.UPDATE,
              ValidPermissions.DELETE,
            ],
          },

          {
            resourse: ValidResourses.USER,
            permissions: [
              ValidPermissions.CREATE,
              ValidPermissions.READ,
              ValidPermissions.UPDATE,
              ValidPermissions.DELETE,

              ValidPermissions.UPDATE_CASHIERS, //! cashier
            ],
          },

          {
            resourse: ValidResourses.CUSTOMER,
            permissions: [
              ValidPermissions.CREATE,
              ValidPermissions.READ,
              ValidPermissions.UPDATE,
              ValidPermissions.DELETE,
            ],
          },

          {
            resourse: ValidResourses.OFFICE,
            permissions: [
              ValidPermissions.CREATE,
              ValidPermissions.READ,
              ValidPermissions.UPDATE,
              ValidPermissions.DELETE,
            ],
          },

          {
            resourse: ValidResourses.OWNER,
            permissions: [
              ValidPermissions.CREATE,
              ValidPermissions.READ,
              ValidPermissions.UPDATE,
              ValidPermissions.DELETE,
            ],
          },

          {
            resourse: ValidResourses.ROUTE,
            permissions: [
              ValidPermissions.CREATE,
              ValidPermissions.READ,
              ValidPermissions.UPDATE,
              ValidPermissions.DELETE,
            ],
          },

          {
            resourse: ValidResourses.BUS,
            permissions: [
              ValidPermissions.CREATE,
              ValidPermissions.READ,
              ValidPermissions.UPDATE,
              ValidPermissions.DELETE,
            ],
          },

          {
            resourse: ValidResourses.TRAVEL,
            //! APPROVE: el super-admin actúa como empresa mandando ?companyId=X
            permissions: [ValidPermissions.READ, ValidPermissions.APPROVE],
          },

          {
            resourse: ValidResourses.CASHIER,
            permissions: [
              ValidPermissions.CREATE,
              ValidPermissions.READ,
              ValidPermissions.UPDATE,
              ValidPermissions.DELETE,

              ValidPermissions.READ_CASHIERS, //! cashier
            ],
          },

          {
            resourse: ValidResourses.FILE,
            permissions: [
              ValidPermissions.CREATE,
              ValidPermissions.READ,
              ValidPermissions.DELETE,
            ],
          },

          {
            resourse: ValidResourses.BANK_ACCOUNT,
            permissions: [
              ValidPermissions.READ,
              ValidPermissions.UPDATE,
              ValidPermissions.DELETE,
            ],
          },

          {
            resourse: ValidResourses.PLACE,
            permissions: [ValidPermissions.CREATE, ValidPermissions.UPDATE],
          },

          {
            resourse: ValidResourses.TICKET,
            permissions: [ValidPermissions.READ],
          },
        ],
      },

      //! COMPANY-ADMIN

      {
        name: StaticRoles.COMPANY_ADMIN,
        isStatic: true,
        permissions: [
          {
            resourse: ValidResourses.DASHBOARD,
            permissions: [ValidPermissions.READ_COMPANY],
          },

          {
            resourse: ValidResourses.COMMISSION,
            permissions: [ValidPermissions.READ_COMPANY],
          },

          {
            //! Ventas por cajero (GET /reports/sales/by-cashier), solo de su empresa
            resourse: ValidResourses.REPORT,
            permissions: [ValidPermissions.READ_COMPANY],
          },

          {
            resourse: ValidResourses.ROL,
            permissions: [ValidPermissions.READ_CASHIERS], //! cashier
          },

          {
            resourse: ValidResourses.USER,
            permissions: [ValidPermissions.UPDATE_CASHIERS], //! cashier
          },

          {
            resourse: ValidResourses.OFFICE,
            permissions: [
              ValidPermissions.CREATE,
              ValidPermissions.READ,
              ValidPermissions.UPDATE,
              ValidPermissions.DELETE,
            ],
          },

          {
            resourse: ValidResourses.OWNER,
            permissions: [
              ValidPermissions.CREATE,
              ValidPermissions.READ,
              ValidPermissions.UPDATE,
              ValidPermissions.DELETE,
            ],
          },

          {
            resourse: ValidResourses.BUS,
            permissions: [
              ValidPermissions.CREATE,
              ValidPermissions.READ,
              ValidPermissions.UPDATE,
              ValidPermissions.DELETE,
            ],
          },

          {
            resourse: ValidResourses.ROUTE,
            permissions: [
              ValidPermissions.CREATE,
              ValidPermissions.READ,
              ValidPermissions.UPDATE,
              ValidPermissions.DELETE,
            ],
          },

          {
            resourse: ValidResourses.TRAVEL,
            permissions: [ValidPermissions.READ, ValidPermissions.APPROVE],
          },

          {
            resourse: ValidResourses.CASHIER,
            permissions: [
              ValidPermissions.CREATE,
              ValidPermissions.READ,
              ValidPermissions.UPDATE,
              ValidPermissions.DELETE,

              ValidPermissions.READ_CASHIERS, //! cashier
            ],
          },

          {
            resourse: ValidResourses.FILE,
            permissions: [ValidPermissions.CREATE, ValidPermissions.DELETE],
          },

          {
            resourse: ValidResourses.TICKET,
            permissions: [ValidPermissions.READ],
          },
        ],
      },

      //! CASHIER

      {
        name: StaticRoles.CASHIER,
        isStatic: true,
        permissions: [
          {
            resourse: ValidResourses.BUS_CASHIER,
            permissions: [ValidPermissions.READ],
          },

          {
            resourse: ValidResourses.TRAVEL_CASHIER,
            permissions: [
              ValidPermissions.CREATE,
              ValidPermissions.READ,
              ValidPermissions.CANCEL,
              ValidPermissions.CLOSE,
              ValidPermissions.UPDATE,
            ],
          },

          {
            resourse: ValidResourses.TICKET_CASHIER,
            permissions: [
              ValidPermissions.CREATE,
              ValidPermissions.READ,
              ValidPermissions.UPDATE,
              ValidPermissions.CONFIRM,
              ValidPermissions.CANCEL,
            ],
          },

          {
            resourse: ValidResourses.ROUTES_CASHIER,
            permissions: [ValidPermissions.READ],
          },

          {
            resourse: ValidResourses.CUSTOMER_CASHIER,
            permissions: [ValidPermissions.CREATE, ValidPermissions.READ],
          },
        ],
      },

      //! CASHIER_SELLER

      {
        name: StaticRoles.CASHIER_SELLER,
        isStatic: true,
        permissions: [
          {
            resourse: ValidResourses.TRAVEL_CASHIER,
            permissions: [ValidPermissions.READ],
          },

          {
            resourse: ValidResourses.ROUTES_CASHIER,
            permissions: [ValidPermissions.READ],
          },

          {
            resourse: ValidResourses.TICKET_CASHIER,
            permissions: [
              ValidPermissions.CREATE,
              ValidPermissions.READ,
              ValidPermissions.UPDATE,
              ValidPermissions.CONFIRM,
              ValidPermissions.CANCEL,
            ],
          },

          {
            resourse: ValidResourses.CUSTOMER_CASHIER,
            permissions: [ValidPermissions.CREATE, ValidPermissions.READ],
          },
        ],
      },

      //! CASHIER_OWNER

      {
        name: StaticRoles.CASHIER_OWNER,
        isStatic: true,
        permissions: [
          {
            resourse: ValidResourses.ROUTES_CASHIER,
            permissions: [ValidPermissions.READ],
          },

          {
            resourse: ValidResourses.TRAVEL_CASHIER,
            permissions: [ValidPermissions.READ_OWNER],
          },
        ],
      },
    ];

    // --------------------------------------------------------------------------
    // 1.  Se buscan los roles estáticos en la base de datos
    // --------------------------------------------------------------------------

    for (const roleData of staticRoles) {
      let role = await this.rolRepository.findOne({
        where: { name: roleData.name },
        relations: ['permissions'],
      });

      if (!role) {
        role = this.rolRepository.create({
          name: roleData.name,
          isStatic: roleData.isStatic,
        });
        role = await this.rolRepository.save(role);
        role.permissions = [];
        this.logger.log(`✅ Rol creado: ${roleData.name}`);
      }

      // --------------------------------------------------------------------------
      // 2.  Se sincronizan los permisos para cada rol
      // --------------------------------------------------------------------------

      for (const { resourse, permissions } of roleData.permissions) {
        let existing = role.permissions.find((p) => p.resourse === resourse);

        if (!existing) {
          existing = this.permissionRepository.create({
            resourse,
            permissions,
            rol: role,
          });
          await this.permissionRepository.save(existing);
          this.logger.log(`🆕 Permiso creado para ${role.name}: ${resourse}`);
        } else {
          const changed =
            permissions.sort().join(',') !==
            existing.permissions.sort().join(',');
          if (changed) {
            existing.permissions = permissions;
            await this.permissionRepository.save(existing);
            this.logger.log(
              `🔄 Permiso actualizado para ${role.name}: ${resourse}`,
            );
          }
        }
      }

      // --------------------------------------------------------------------------
      // 3.  Se eliminan permisos obsoletos para cada rol
      // --------------------------------------------------------------------------

      const validResources = roleData.permissions.map((p) => p.resourse);
      const obsolete = role.permissions.filter(
        (p) => !validResources.includes(p.resourse as ValidResourses), //! por el error
      );
      if (obsolete.length > 0) {
        await this.permissionRepository.remove(obsolete);
        this.logger.log(
          `🗑️ Eliminados permisos obsoletos de ${role.name}: ${obsolete
            .map((p) => p.resourse)
            .join(', ')}`,
        );
      }
    }

    this.logger.log('✅ Seed completado correctamente');
  }
}
