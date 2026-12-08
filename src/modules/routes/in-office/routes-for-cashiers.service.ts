// Nest framework
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

// Librerías externas
import { Repository } from 'typeorm';

// Entidades
import { Route } from '../entities/route.entity';
import { Office } from 'src/modules/offices/entities/office.entity';

@Injectable()
export class RoutesForCashierService {
  constructor(
    @InjectRepository(Route)
    private readonly routeRepository: Repository<Route>,
  ) {}

  //? ============================================================================================== */
  //?                                       FindAll                                                  */
  //? ============================================================================================== */

  //! rutas que salen de la oficina del cajero
  async findAll(office: Office) {
    return await this.routeRepository.find({
      where: {
        enabled: true,
        officeOrigin: { id: office.id },
      },
    });
  }

  //? ============================================================================================== */
  //?                                   FindAllForOwner                                              */
  //? ============================================================================================== */

  //! todas las rutas de la empresa (cualquier rol de caja). El cajero puede crear viajes en cualquiera
  async findAllForOwner(companyId: number) {
    return await this.routeRepository.find({
      where: {
        enabled: true,
        officeOrigin: { company: { id: companyId } },
      },
    });
  }
}
