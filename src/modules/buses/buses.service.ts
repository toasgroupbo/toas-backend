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
import { SeatType } from './enums';
import { TravelStatus } from '../travels/enums';

// DTOs
import { CreateBusDto, UpdateBusDto, DeckLayoutDto } from './dto';

// Entidades
import { Bus } from './entities/bus.entity';
import { BusType } from './entities/bus-type.entity';
import { Owner } from '../owners/entities/owner.entity';
import { Travel } from '../travels/entities/travel.entity';

// Servicios / helpers
import { handleDBExceptions } from 'src/common/helpers/handleDBExceptions';

//! TravelSeat.seatNumber es varchar(3): uno más largo hacía fallar con 500 la creación del viaje
const MAX_SEAT_NUMBER_LENGTH = 3;

@Injectable()
export class BusesService {
  constructor(
    @InjectRepository(Bus)
    private readonly busRepository: Repository<Bus>,

    private readonly dataSource: DataSource,
  ) {}

  //? ============================================================================================== */
  //?                                        Create                                                  */
  //? ============================================================================================== */

  async create(dto: CreateBusDto, companyId: number) {
    await this.assertOwnerOfCompany(dto.ownerId, companyId);
    await this.validatePlaqueAvailable(dto.plaque, companyId);
    this.validateLayout(dto.busType.decks);

    try {
      const { busType, ownerId, ...data } = dto;

      const newBus = this.busRepository.create({
        ...data,
        owner: { id: ownerId },
        busType,
        decks: busType.decks.length > 1, //! si el bus tiene dos pisos
        company: { id: companyId },
      });
      return await this.busRepository.save(newBus);
    } catch (error) {
      handleDBExceptions(error);
    }
  }

  //? ============================================================================================== */
  //?                                        FindAll                                                 */
  //? ============================================================================================== */

  async findAll(companyId: number) {
    const buses = await this.busRepository.find({
      where: {
        company: { id: companyId },
        enabled: true,
      },
      relations: { owner: true, busType: true, company: true },
    });
    return buses;
  }

  //? ============================================================================================== */
  //?                                        FindOne                                                 */
  //? ============================================================================================== */

  async findOne(id: number, companyId: number) {
    const bus = await this.busRepository.findOne({
      where: {
        id,
        company: { id: companyId },
        enabled: true,
      },
      relations: { owner: true, busType: true, company: true },
    });
    if (!bus) throw new NotFoundException('Bus not found');
    return bus;
  }

  //? ============================================================================================== */
  //?                                        Update                                                  */
  //? ============================================================================================== */

  //! - ownerId: antes se validaba pero no se guardaba (no es columna): el dueño nunca cambiaba y los
  //!   viajes nuevos se le seguían asignando (y pagando) al anterior. Los viajes ya creados no cambian
  //! - busType: se actualiza el plano existente y se recalcula `decks` (antes se creaba un plano nuevo,
  //!   el viejo quedaba huérfano y `decks` no cambiaba). Los viajes ya creados copiaron sus asientos
  async update(id: number, dto: UpdateBusDto, companyId: number) {
    const bus = await this.findOne(id, companyId);
    const { ownerId, busType, ...data } = dto;

    if (ownerId) {
      await this.assertOwnerOfCompany(ownerId, companyId);
    }

    //! solo si cambia de verdad: un bus ya duplicado se puede seguir editando si el form reenvía su placa
    if (
      data.plaque &&
      this.normalizePlaque(data.plaque) !== this.normalizePlaque(bus.plaque)
    ) {
      await this.validatePlaqueAvailable(data.plaque, companyId);
    }

    if (busType) {
      this.validateLayout(busType.decks);
    }

    try {
      Object.assign(bus, data);

      if (ownerId) {
        bus.owner = { id: ownerId } as Owner;
      }

      if (busType) {
        if (bus.busType) {
          bus.busType.decks = busType.decks;
        } else {
          bus.busType = this.dataSource.manager.create(BusType, busType);
        }
        bus.decks = busType.decks.length > 1;
      }

      await this.busRepository.save(bus);
      return await this.findOne(bus.id, companyId);
    } catch (error) {
      handleDBExceptions(error);
    }
  }

  //? ============================================================================================== */
  //?                                        Delete                                                  */
  //? ============================================================================================== */

  async remove(id: number, companyId: number) {
    const bus = await this.findOne(id, companyId);

    //! solo viajes habilitados (un viaje deshabilitado no retiene al bus), como empresas y oficinas
    const hasOpenTravels = await this.dataSource.manager.exists(Travel, {
      where: [
        //! un viaje cancelado ya liberó asientos y devolvió saldos: no retiene al bus
        {
          bus: { id: bus.id },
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
          bus: { id: bus.id },
          enabled: true,
          travel_status: TravelStatus.CLOSED,
          arrival_time: MoreThan(new Date()),
        },
      ],
    });

    if (hasOpenTravels) {
      throw new BadRequestException(
        'No se puede eliminar el bus porque tiene salidas sin cerrar o en curso',
      );
    }

    try {
      await this.dataSource.transaction(async (manager) => {
        //! Deshabilitar busType
        if (bus.busType) {
          await manager.update(
            BusType,
            { id: bus.busType.id },
            { enabled: false },
          );
        }

        //! Deshabilitar bus
        await manager.update(Bus, { id: bus.id }, { enabled: false });
      });

      return {
        message: 'Bus Disabled',
        disabled: bus,
      };
    } catch (error) {
      handleDBExceptions(error);
    }
  }

  //? ============================================================================================== */
  //?                                        Helpers                                                 */
  //? ============================================================================================== */

  private async assertOwnerOfCompany(ownerId: number, companyId: number) {
    const ownerExists = await this.dataSource.manager.exists(Owner, {
      where: {
        id: ownerId,
        enabled: true,
        companyOwner: { company: { id: companyId }, enabled: true },
      },
    });
    if (!ownerExists)
      throw new NotFoundException('Owner not found or disabled');
  }

  //* ============================================================================================== */

  //! el plano se copia a TravelSeat al crear cada viaje: un plano inválido fallaba recién ahí (500) o
  //! mostraba asientos sin nombre o duplicados en la app
  private validateLayout(decks: DeckLayoutDto[]) {
    const errors: string[] = [];

    const deckNumbers = decks.map((d) => d.deck);
    if (new Set(deckNumbers).size !== deckNumbers.length) {
      errors.push('Deck numbers must be unique');
    }

    const seatNumbers = new Set<string>();

    for (const deck of decks) {
      const positions = new Set<string>();

      for (const seat of deck.seats) {
        const where = `deck ${deck.deck}, row ${seat.row}, column ${seat.column}`;
        const position = `${seat.row}-${seat.column}`;

        if (positions.has(position)) {
          errors.push(`Two cells in the same position (${where})`);
        }
        positions.add(position);

        const seatNumber = seat.seatNumber?.trim() ?? '';

        if (seatNumber.length > MAX_SEAT_NUMBER_LENGTH) {
          errors.push(
            `Seat number "${seatNumber}" is longer than ${MAX_SEAT_NUMBER_LENGTH} characters (${where})`,
          );
        }

        if (seat.type !== SeatType.SEAT) continue;

        if (!seatNumber) {
          errors.push(`Seat without number (${where})`);
        } else if (seatNumbers.has(seatNumber)) {
          errors.push(`Seat number "${seatNumber}" is repeated (${where})`);
        } else {
          seatNumbers.add(seatNumber);
        }
      }
    }

    if (!seatNumbers.size && !errors.length) {
      errors.push('The bus layout has no seats');
    }

    if (errors.length) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'INVALID_BUS_LAYOUT',
        message: errors,
      });
    }
  }

  //* ============================================================================================== */

  //! misma regla en JS y en SQL: sin guiones ni espacios y en mayúsculas
  private normalizePlaque(plaque: string) {
    return plaque.replace(/[-\s]/g, '').toUpperCase();
  }

  //! ABC-1234 y abc 1234 son el mismo bus físico: si no, el chequeo de viajes solapados por bus.id no lo detecta
  private async validatePlaqueAvailable(plaque: string, companyId: number) {
    const plaqueInUse = await this.busRepository
      .createQueryBuilder('bus')
      .where(`UPPER(REGEXP_REPLACE(bus.plaque, '[-\\s]', '', 'g')) = :plaque`, {
        plaque: this.normalizePlaque(plaque),
      })
      .andWhere('bus.enabled = true')
      .andWhere('bus.companyId = :companyId', { companyId })
      .getExists();

    if (plaqueInUse) {
      throw new ConflictException('Ya existe un bus activo con estas placas');
    }
  }
}
