// Nest framework
import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

// Librerías externas
import { In, Not, MoreThan, DataSource, Repository } from 'typeorm';

// Tipos (interfaces + enums)
import { TravelStatus } from '../travels/enums';
import { StaticRoles } from 'src/auth/enums/roles.enum';

// DTOs
import { CreateCompanyDto, UpdateCompanyDto } from './dto';
import { ReportPaginationDto } from './pagination/report-pagination.dto';

// Entidades
import { Bus } from '../buses/entities/bus.entity';
import { Company } from './entities/company.entity';
import { User } from '../users/entities/user.entity';
import { Route } from '../routes/entities/route.entity';
import { Travel } from '../travels/entities/travel.entity';
import { Office } from '../offices/entities/office.entity';
import { BusType } from '../buses/entities/bus-type.entity';
import { CompanyOwner } from './entities/company-owners.entity';
import { BankAccount } from '../bank-accounts/entities/bank-account.entity';

// Servicios / helpers
import { handleDBExceptions } from 'src/common/helpers/handleDBExceptions';
import { RolesService } from '../roles/roles.service';
import { assertCompleteBankAccount } from '../bank-accounts/helpers/assert-complete-bank-account';
import { boliviaDayRange } from 'src/common/helpers/bolivia-date';

//! fila del reporte de ventas: Postgres devuelve SUM de decimal/int como texto
export interface SalesReportRow {
  companyId: number;
  companyName: string;
  total: string;
  totalCommission: string;
  netToCompany: string;
  ticketsOfficeCount: string;
  cashAmount: string;
  qrAmount: string;
  ticketsAppCount: string;
  appAmount: string;
  ticketsCount: string;
}

@Injectable()
export class CompanyService {
  constructor(
    @InjectRepository(Company)
    private readonly companyRepository: Repository<Company>,

    private readonly rolService: RolesService,

    private readonly dataSource: DataSource,
  ) {}

  //? ============================================================================================== */
  //?                                        Create                                                  */
  //? ============================================================================================== */

  async create(dto: CreateCompanyDto) {
    try {
      const { bankAccount, manager, ...data } = dto;

      const rol = await this.rolService.findOneByName(
        StaticRoles.COMPANY_ADMIN,
      );
      if (!rol) {
        throw new NotFoundException('Role COMPANY_ADMIN not found');
      }

      const newCompany = this.companyRepository.create({
        ...data,
        commission_company: String(data.commission_company),
        users: [{ ...manager, rol: { id: rol.id } }],
        bankAccount,
      });

      const company = await this.companyRepository.save(newCompany);

      //! el admin se crea por cascade y save() lo devuelve con el hash de la contraseña: nunca
      //! devolverlo (antes salía en la respuesta)
      return {
        ...company,
        users: company.users.map(({ password: _, ...user }) => user),
      };
    } catch (error) {
      handleDBExceptions(error);
    }
  }

  //? ============================================================================================== */
  //?                                        FindAll                                                 */
  //? ============================================================================================== */

  async findAll(enabled: boolean = true) {
    //! El filtro en users actúa como INNER JOIN: solo retorna companies que
    //! tengan al menos un usuario con rol COMPANY_ADMIN, y carga únicamente
    //! ese usuario en la relación users de la respuesta.
    return this.companyRepository.find({
      where: {
        enabled,
        users: { rol: { name: StaticRoles.COMPANY_ADMIN } },
      },
      relations: { bankAccount: true, users: true },
    });
  }

  //? ============================================================================================== */
  //?                                   Sales_Report                                                 */
  //? ============================================================================================== */

  async salesReport(pagination: ReportPaginationDto) {
    const { start, end } = this.reportRange(pagination);

    const result = await this.companyRepository
      .createQueryBuilder('company')

      //! SOLO EMPRESAS HABILITADAS
      .where('company.enabled = :enabled', {
        enabled: true,
      })

      //! join filtrado
      .leftJoin(
        'company.travels',
        'travel',
        'travel.travel_status = :status AND travel.closedAt BETWEEN :start AND :end',
        {
          status: TravelStatus.CLOSED,
          start,
          end,
        },
      )

      //! SELECT
      .select('company.id', 'companyId')
      .addSelect('company.name', 'companyName')

      .addSelect('COALESCE(SUM(travel.total), 0)', 'total')
      .addSelect('COALESCE(SUM(travel.total_commission), 0)', 'totalCommission')
      .addSelect('COALESCE(SUM(travel.net_to_company), 0)', 'netToCompany')

      .addSelect(
        'COALESCE(SUM(travel.tickets_office_count), 0)',
        'ticketsOfficeCount',
      )
      .addSelect('COALESCE(SUM(travel.cash_amount), 0)', 'cashAmount')
      .addSelect('COALESCE(SUM(travel.qr_amount), 0)', 'qrAmount')

      .addSelect(
        'COALESCE(SUM(travel.tickets_app_count), 0)',
        'ticketsAppCount',
      )
      .addSelect('COALESCE(SUM(travel.app_amount), 0)', 'appAmount')

      .addSelect('COALESCE(SUM(travel.tickets_count), 0)', 'ticketsCount')

      //! GROUP BY
      .groupBy('company.id')
      .addGroupBy('company.name')

      // ordenar por más ventas
      .orderBy('total', 'DESC')

      .getRawMany<SalesReportRow>();

    return result;
  }

  //* ============================================================================================== */

  //! días completos en hora de Bolivia, como el resto de los filtros. Sin fechas = hoy en Bolivia
  //! (antes "hoy" se calculaba con la hora del servidor, UTC: de 20:00 a 24:00 mostraba el día siguiente)
  private reportRange({ startDate, endDate }: ReportPaginationDto) {
    if (startDate) {
      return {
        start: boliviaDayRange(startDate).start,
        end: boliviaDayRange(endDate ?? startDate).end,
      };
    }

    if (endDate) {
      return {
        start: boliviaDayRange('1970-01-01').start,
        end: boliviaDayRange(endDate).end,
      };
    }

    return boliviaDayRange();
  }

  //? ============================================================================================== */
  //?                                        FindOne                                                 */
  //? ============================================================================================== */

  async findOne(id: number) {
    const company = await this.companyRepository.findOne({
      where: {
        id,
        users: { rol: { name: StaticRoles.COMPANY_ADMIN } },
        enabled: true,
      },
      relations: { bankAccount: true, users: true },
    });
    if (!company) throw new NotFoundException('Company not found');
    return company;
  }

  //? ============================================================================================== */
  //?                                        Update                                                  */
  //? ============================================================================================== */

  async update(id: number, dto: UpdateCompanyDto) {
    const company = await this.companyRepository.findOne({
      where: { id, enabled: true },
      relations: { bankAccount: true },
    });

    if (!company) throw new NotFoundException('Company not found');

    const { bankAccount, ...rest } = dto;

    //! sin cuenta todavía: se crea, y entonces tiene que venir completa. Antes daba 500
    //! (Object.assign sobre una cuenta que no existía)
    if (bankAccount && !company.bankAccount) {
      await assertCompleteBankAccount(bankAccount, 'company');
    }

    try {
      Object.assign(company, rest);

      if (bankAccount) {
        company.bankAccount = company.bankAccount
          ? Object.assign(company.bankAccount, bankAccount)
          : this.companyRepository.manager.create(BankAccount, bankAccount);
      }

      return await this.companyRepository.save(company);
    } catch (error) {
      handleDBExceptions(error);
    }
  }

  //? ============================================================================================== */
  //?                                        Delete                                                  */
  //? ============================================================================================== */

  //! deshabilita la empresa con sus oficinas, rutas, cajeros, buses y tipos de bus. Antes cargaba
  //! todos los buses con todos sus viajes y los dueños con sus usuarios, y lo devolvía todo
  async remove(id: number) {
    const company = await this.companyRepository.findOne({
      where: { id, enabled: true },
      relations: { companyOwner: { owner: true } },
    });

    if (!company) {
      throw new NotFoundException('Company Not Found');
    }

    const hasEnabledOwner = company.companyOwner.some(
      (rel) => rel.enabled && rel.owner?.enabled,
    );

    if (hasEnabledOwner) {
      throw new BadRequestException(
        'No se puede deshabilitar la empresa porque tiene propietarios habilitados',
      );
    }

    //! mismo criterio que borrar un bus. Antes los viajes abiertos quedaban activos (la app seguía
    //! vendiendo) y nadie podía cerrarlos porque los cajeros quedaban deshabilitados
    const hasOpenTravels = await this.dataSource.manager.exists(Travel, {
      where: [
        {
          company: { id: company.id },
          enabled: true,
          travel_status: Not(
            In([
              TravelStatus.CLOSED,
              TravelStatus.REJECTED,
              TravelStatus.CANCELLED,
            ]),
          ),
        },
        //! cerrado no significa que llegó: el bus sigue en ruta hasta su arrival_time
        {
          company: { id: company.id },
          enabled: true,
          travel_status: TravelStatus.CLOSED,
          arrival_time: MoreThan(new Date()),
        },
      ],
    });

    if (hasOpenTravels) {
      throw new BadRequestException(
        'The company has open travels or buses on the road: close or cancel them first',
      );
    }

    await this.dataSource.transaction(async (manager) => {
      const offices = await manager.find(Office, {
        where: { company: { id: company.id } },
        relations: { origenRoutes: true, destinationRoutes: true },
      });

      //! Deshabilitar routes
      const routeIds = [
        ...new Set(
          offices.flatMap((office) => [
            ...(office.origenRoutes?.map((r) => r.id) ?? []),
            ...(office.destinationRoutes?.map((r) => r.id) ?? []),
          ]),
        ),
      ];

      if (routeIds.length) {
        await manager.update(Route, { id: In(routeIds) }, { enabled: false });
      }

      //! Deshabilitar offices
      const officeIds = offices.map((o) => o.id);
      if (officeIds.length) {
        await manager.update(Office, { id: In(officeIds) }, { enabled: false });
      }

      //! Deshabilitar users: admins y cajeros de la empresa, y los cajeros de sus oficinas
      await manager.update(
        User,
        { company: { id: company.id } },
        { enabled: false },
      );
      if (officeIds.length) {
        await manager.update(
          User,
          { office: { id: In(officeIds) } },
          { enabled: false },
        );
      }

      //! Deshabilitar buses y sus busTypes
      const buses = await manager.find(Bus, {
        where: { company: { id: company.id } },
        relations: { busType: true },
      });

      const busIds = buses.map((b) => b.id);
      if (busIds.length) {
        await manager.update(Bus, { id: In(busIds) }, { enabled: false });
      }

      const busTypeIds = buses
        .filter((b) => b.busType)
        .map((b) => b.busType.id);
      if (busTypeIds.length) {
        await manager.update(
          BusType,
          { id: In(busTypeIds) },
          { enabled: false },
        );
      }

      //! Deshabilitar relación OwnerCompany
      await manager.update(
        CompanyOwner,
        { company: { id: company.id }, enabled: true },
        { enabled: false },
      );

      //! Deshabilitar company
      await manager.update(Company, { id: company.id }, { enabled: false });
    });

    //! solo los datos de la empresa, sin relaciones
    const { companyOwner: _, ...companyData } = company;

    return {
      message: 'Company disabled',
      company: { ...companyData, enabled: false },
    };
  }
}
