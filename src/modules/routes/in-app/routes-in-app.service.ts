// Nest framework
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

// Librerías externas
import { Repository } from 'typeorm';

// Entidades
import { Route } from '../entities/route.entity';

@Injectable()
export class RoutesInAppService {
  constructor(
    @InjectRepository(Route)
    private readonly routeRepository: Repository<Route>,
  ) {}

  //? ============================================================================================== */
  //?                                       FindAll                                                  */
  //? ============================================================================================== */

  async findAll() {
    return await this.routeRepository.find({ where: { enabled: true } });
  }
}
