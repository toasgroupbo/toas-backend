// Nest framework
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

// Librerías externas
import { EntityManager, Repository } from 'typeorm';

// Entidades
import { Customer } from './entities/customer.entity';
import { Passenger } from './entities/passenger.entity';

// Servicios / helpers
import { handleDBExceptions } from 'src/common/helpers/handleDBExceptions';

//! máximo de pasajeros guardados por cliente: al pasarse se desvincula el más viejo
const MAX_PASSENGERS_PER_CUSTOMER = 10;

interface PassengerData {
  fullName: string;
  ci: string;
  birthDate?: string | null;
}

@Injectable()
export class PassengersService {
  constructor(
    @InjectRepository(Passenger)
    private readonly passengerRepository: Repository<Passenger>,
  ) {}

  //? ============================================================================================== */
  //?                                   Create_Base                                                  */
  //? ============================================================================================== */

  //! busca o crea el pasajero por CI (compartido entre oficina y app) y, si viene un customer,
  //! lo guarda en su lista de pasajeros
  async createBase(
    dto: PassengerData,
    manager: EntityManager,
    customer?: Customer,
  ): Promise<Passenger> {
    try {
      const passenger = await this.findOrCreateByCi(dto, manager);

      //  =========================
      //  OFFICE (sin customer)
      //  =========================

      if (!customer) return passenger;

      //  =========================
      //  APP (con customer)
      //  =========================

      const customerWithPassengers = await manager.findOne(Customer, {
        where: { id: customer.id },
        relations: { passengers: true },
      });

      if (!customerWithPassengers) {
        throw new NotFoundException('Customer not found');
      }

      const alreadyLinked = customerWithPassengers.passengers.some(
        (p) => p.ci === dto.ci,
      );
      if (alreadyLinked) return passenger;

      if (
        customerWithPassengers.passengers.length >= MAX_PASSENGERS_PER_CUSTOMER
      ) {
        const oldestPassenger = customerWithPassengers.passengers.sort(
          (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
        )[0];

        customerWithPassengers.passengers =
          customerWithPassengers.passengers.filter(
            (p) => p.id !== oldestPassenger.id,
          );
      }

      customerWithPassengers.passengers.push(passenger);
      await manager.save(Customer, customerWithPassengers);

      return passenger;
    } catch (error) {
      handleDBExceptions(error);
      throw error;
    }
  }

  //* ============================================================================================== */

  //! INSERT ... ON CONFLICT DO NOTHING (ci es unique): si dos ventas guardan a la vez el mismo
  //! CI nuevo (dos clientes, o un cliente y un cajero), la segunda ya no falla con 409
  //! "Key (ci)=... already exists": espera a la primera y usa el pasajero que creó
  private async findOrCreateByCi(
    dto: PassengerData,
    manager: EntityManager,
  ): Promise<Passenger> {
    const repository = manager.getRepository(Passenger);

    let passenger = await repository.findOne({ where: { ci: dto.ci } });

    if (!passenger) {
      await repository
        .createQueryBuilder()
        .insert()
        .into(Passenger)
        .values({
          fullName: dto.fullName,
          ci: dto.ci,
          birthDate: dto.birthDate ?? null,
        })
        .orIgnore()
        .execute();

      passenger = await repository.findOneOrFail({ where: { ci: dto.ci } });
    }

    //! el pasajero se comparte por CI: el último nombre y fecha de nacimiento cargados pisan a los
    //! anteriores (la copia de cada ticket no cambia)
    const birthDateChanged =
      !!dto.birthDate && passenger.birthDate !== dto.birthDate;

    if (passenger.fullName !== dto.fullName || birthDateChanged) {
      passenger.fullName = dto.fullName;
      if (dto.birthDate) passenger.birthDate = dto.birthDate;
      await repository.save(passenger);
    }

    return passenger;
  }

  //? ============================================================================================== */
  //?                                        FindOne                                                 */
  //? ============================================================================================== */

  async findOne(ci: string) {
    const passenger = await this.passengerRepository.findOne({
      where: { ci },
    });
    if (!passenger) throw new NotFoundException('Passenger not found');

    return passenger;
  }

  //? ============================================================================================== */
  //?                                   FindAllInApp                                                 */
  //? ============================================================================================== */

  async findAllInApp(customer: Customer) {
    return this.passengerRepository
      .createQueryBuilder('passenger')
      .innerJoin('passenger.customers', 'customer')
      .where('customer.id = :customerId', { customerId: customer.id })
      .orderBy('passenger.createdAt', 'DESC')
      .getMany();
  }
}
