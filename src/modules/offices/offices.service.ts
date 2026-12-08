// Nest framework
import {
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

// Librerías externas
import { In, Not, MoreThan, DataSource, Repository } from 'typeorm';

// Tipos (interfaces + enums)
import { TravelStatus } from '../travels/enums';

// DTOs
import { CreateOfficeDto, UpdateOfficeDto } from './dto';

// Entidades
import { Place } from './entities/place.entity';
import { Office } from './entities/office.entity';
import { Route } from '../routes/entities/route.entity';
import { Travel } from '../travels/entities/travel.entity';

// Servicios / helpers
import { handleDBExceptions } from 'src/common/helpers/handleDBExceptions';

@Injectable()
export class OfficesService {
  constructor(
    @InjectRepository(Office)
    private readonly officeRepository: Repository<Office>,

    private readonly dataSource: DataSource,
  ) {}

  //? ============================================================================================== */
  //?                                        Create                                                  */
  //? ============================================================================================== */

  async create(dto: CreateOfficeDto, companyId: number) {
    const { placeId, ...data } = dto;

    //! antes un lugar inexistente daba 409 con el texto de la FK
    const placeExists = await this.dataSource.manager.existsBy(Place, {
      id: placeId,
    });
    if (!placeExists) throw new NotFoundException('Place not found');

    try {
      const newOffice = this.officeRepository.create({
        ...data,
        company: { id: companyId },
        place: { id: placeId },
      });
      return await this.officeRepository.save(newOffice);
    } catch (error) {
      handleDBExceptions(error);
    }
  }

  //? ============================================================================================== */
  //?                                        FindAll                                                 */
  //? ============================================================================================== */

  async findAll(companyId: number) {
    const offices = await this.officeRepository.find({
      where: { company: { id: companyId }, enabled: true },
      relations: { place: true },
    });
    return offices;
  }

  //? ============================================================================================== */
  //?                                        FindOne                                                 */
  //? ============================================================================================== */

  async findOne(id: number, companyId: number) {
    const office = await this.officeRepository.findOne({
      where: { id, company: { id: companyId }, enabled: true },
      relations: { place: true },
    });
    if (!office) throw new NotFoundException('Office not found');
    return office;
  }

  //? ============================================================================================== */
  //?                                        Update                                                  */
  //? ============================================================================================== */

  async update(id: number, dto: UpdateOfficeDto, companyId: number) {
    const office = await this.findOne(id, companyId);
    try {
      Object.assign(office, dto);
      return await this.officeRepository.save(office);
    } catch (error) {
      handleDBExceptions(error);
    }
  }

  //? ============================================================================================== */
  //?                                        Delete                                                  */
  //? ============================================================================================== */

  async remove(id: number, companyId: number) {
    const office = await this.officeRepository.findOne({
      where: { id, company: { id: companyId }, enabled: true },
      relations: {
        cashiers: true,
        origenRoutes: true,
        destinationRoutes: true,
      },
    });

    if (!office) throw new NotFoundException('Office not found');

    const hasEnabledCashiers = office.cashiers?.some((c) => c.enabled);

    if (hasEnabledCashiers) {
      throw new BadRequestException(
        'No se puede deshabilitar la oficina porque tiene cajeros habilitados',
      );
    }

    //! Obtener IDs de rutas
    const routeIds = [
      ...new Set([
        ...(office.origenRoutes?.map((r) => r.id) ?? []),
        ...(office.destinationRoutes?.map((r) => r.id) ?? []),
      ]),
    ];

    //! mismo criterio que buses y empresas: bloquean los viajes sin cerrar y los cerrados con el bus
    //! todavía en ruta. Antes un viaje CANCELADO bloqueaba la oficina para siempre (y uno en ruta no)
    if (routeIds.length) {
      const hasActiveTravel = await this.dataSource.manager.exists(Travel, {
        where: [
          {
            route: { id: In(routeIds) },
            enabled: true,
            travel_status: Not(
              In([
                TravelStatus.CLOSED,
                TravelStatus.REJECTED,
                TravelStatus.CANCELLED,
              ]),
            ),
          },
          {
            route: { id: In(routeIds) },
            enabled: true,
            travel_status: TravelStatus.CLOSED,
            arrival_time: MoreThan(new Date()),
          },
        ],
      });

      if (hasActiveTravel) {
        throw new ConflictException(
          'No se puede deshabilitar la oficina porque tiene rutas con salidas activas',
        );
      }
    }

    await this.dataSource.transaction(async (manager) => {
      //! Deshabilitar rutas
      if (routeIds.length) {
        await manager.update(Route, { id: In(routeIds) }, { enabled: false });
      }

      //! Deshabilitar office
      await manager.update(Office, { id: office.id }, { enabled: false });
    });

    return { message: 'Office disabled', office };
  }
}
