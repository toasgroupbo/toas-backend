// Nest framework
import {
  Injectable,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

// Librerías externas
import { DataSource, In, MoreThan, Not, Repository } from 'typeorm';

// Tipos (interfaces + enums)
import { TravelStatus } from '../travels/enums';

// DTOs
import { CreateRouteDto, UpdateRouteDto } from './dto';

// Entidades
import { Route } from './entities/route.entity';
import { Office } from '../offices/entities/office.entity';
import { Travel } from '../travels/entities/travel.entity';

// Servicios / helpers
import { handleDBExceptions } from 'src/common/helpers/handleDBExceptions';

@Injectable()
export class RoutesService {
  constructor(
    @InjectRepository(Route)
    private readonly routeRepository: Repository<Route>,

    private dataSource: DataSource,
  ) {}

  //? ============================================================================================== */
  //?                                        Create                                                  */
  //? ============================================================================================== */

  async create(dto: CreateRouteDto, companyId: number) {
    const { officeOriginId, officeDestinationId, ...data } = dto;

    //! antes aceptaba oficinas de cualquier empresa: la ruta aparecía en el panel y en los cajeros de otra
    const { officeOrigin, officeDestination } = await this.findRouteOffices(
      officeOriginId,
      officeDestinationId,
      companyId,
    );

    try {
      const newRoute = this.routeRepository.create({
        ...data,
        officeOrigin,
        officeDestination,
      });
      return await this.routeRepository.save(newRoute);
    } catch (error) {
      handleDBExceptions(error);
    }
  }

  //? ============================================================================================== */
  //?                                        FindAll                                                 */
  //? ============================================================================================== */

  async findAll(companyId: number) {
    const routes = await this.routeRepository.find({
      order: { id: 'DESC' },
      where: {
        officeOrigin: { company: { id: companyId } },
        enabled: true,
      },
      relations: {
        officeOrigin: true,
        officeDestination: true,
      },
    });
    return routes;
  }

  //? ============================================================================================== */
  //?                                        FindOne                                                 */
  //? ============================================================================================== */

  async findOne(id: number, companyId: number) {
    const route = await this.routeRepository.findOne({
      where: {
        id,
        officeOrigin: { company: { id: companyId } },
        enabled: true,
      },
      relations: {
        officeOrigin: true,
        officeDestination: true,
      },
    });
    if (!route) throw new NotFoundException('Route not found');
    return route;
  }

  //? ============================================================================================== */
  //?                                        Update                                                  */
  //? ============================================================================================== */

  async update(id: number, dto: UpdateRouteDto, companyId: number) {
    const { officeOriginId, officeDestinationId, ...data } = dto;

    const route = await this.findOne(id, companyId);

    const newOriginId = officeOriginId ?? route.officeOrigin.id;
    const newDestinationId = officeDestinationId ?? route.officeDestination.id;

    //! antes officeOriginId/officeDestinationId se validaban pero Object.assign los descartaba (no son
    //! columnas): respondía 200 sin cambiar nada
    const officesChanged =
      newOriginId !== route.officeOrigin.id ||
      newDestinationId !== route.officeDestination.id;

    if (officesChanged) {
      //! los viajes leen la ruta en vivo: cambiarle las oficinas cambiaría el origen/destino de los
      //! viajes que ya se hicieron. En ese caso se crea una ruta nueva
      const hasTravels = await this.dataSource.manager.exists(Travel, {
        where: { route: { id: route.id } },
      });
      if (hasTravels) {
        throw new ConflictException(
          'The route already has travels: create a new route instead of changing its offices',
        );
      }

      const { officeOrigin, officeDestination } = await this.findRouteOffices(
        newOriginId,
        newDestinationId,
        companyId,
      );
      route.officeOrigin = officeOrigin;
      route.officeDestination = officeDestination;
    }

    try {
      Object.assign(route, data);
      return await this.routeRepository.save(route);
    } catch (error) {
      handleDBExceptions(error);
    }
  }

  //? ============================================================================================== */
  //?                                        Delete                                                  */
  //? ============================================================================================== */

  async remove(id: number, companyId: number) {
    const route = await this.findOne(id, companyId);

    //! mismo criterio que buses, empresas y oficinas: bloquean los viajes sin cerrar y los cerrados con
    //! el bus todavía en ruta. Antes un viaje CANCELADO bloqueaba la ruta para siempre (y uno en ruta no)
    const hasActiveTravel = await this.dataSource.manager.exists(Travel, {
      where: [
        {
          route: { id: route.id },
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
          route: { id: route.id },
          enabled: true,
          travel_status: TravelStatus.CLOSED,
          arrival_time: MoreThan(new Date()),
        },
      ],
    });

    if (hasActiveTravel) {
      throw new ConflictException(
        'No se puede eliminar la ruta porque tiene salidas activas',
      );
    }

    await this.dataSource.manager.update(
      Route,
      { id: route.id },
      { enabled: false },
    );

    return { message: 'Route Disabled', disabled: route };
  }

  //? ============================================================================================== */
  //?                                        Helpers                                                 */
  //? ============================================================================================== */

  //! las dos oficinas tienen que ser distintas, estar habilitadas y ser de la empresa
  private async findRouteOffices(
    officeOriginId: number,
    officeDestinationId: number,
    companyId: number,
  ) {
    if (officeOriginId === officeDestinationId)
      throw new ConflictException(
        'The origin and destination offices must be different',
      );

    const officeOrigin = await this.dataSource.manager.findOne(Office, {
      where: { id: officeOriginId, company: { id: companyId }, enabled: true },
    });
    if (!officeOrigin)
      throw new NotFoundException('Origin office not found or disabled');

    const officeDestination = await this.dataSource.manager.findOne(Office, {
      where: {
        id: officeDestinationId,
        company: { id: companyId },
        enabled: true,
      },
    });
    if (!officeDestination)
      throw new NotFoundException('Destination office not found or disabled');

    return { officeOrigin, officeDestination };
  }
}
