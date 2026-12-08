// Nest framework
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

// Librerías externas
import {
  IsNull,
  Between,
  Repository,
  EntityManager,
  LessThanOrEqual,
  FindManyOptions,
  FindOptionsWhere,
} from 'typeorm';

// Tipos (interfaces + enums)
import { TicketStatus } from '../tickets/enums';

// DTOs
import { CustomerPaginationDto } from './pagination/customer-pagination.dto';

// Entidades
import { Customer } from './entities/customer.entity';
import { Ticket } from '../tickets/entities/ticket.entity';

// Servicios / helpers
import { handleDBExceptions } from 'src/common/helpers/handleDBExceptions';
import { paginate } from 'src/common/pagination/paginate';
import { WalletService } from '../wallet/wallet.service';

//! "tickets comprados" del listado del panel: los pagados y los cancelados (decisión del usuario).
//! No cuenta reservas vencidas, sin pagar ni las canceladas al cerrar el viaje
const COUNTED_TICKET_STATUSES = [TicketStatus.SOLD, TicketStatus.CANCELLED];

@Injectable()
export class CustomersService {
  constructor(
    @InjectRepository(Customer)
    private readonly customerRepository: Repository<Customer>,

    @InjectRepository(Ticket)
    private readonly ticketRepository: Repository<Ticket>,

    private readonly walletService: WalletService,
  ) {}

  //? ============================================================================================== */
  //?                                        FindAll                                                 */
  //? ============================================================================================== */

  async findAll(pagination: CustomerPaginationDto) {
    const where: FindOptionsWhere<Customer> = { accountDeletedAt: IsNull() };

    if ('is_verified' in pagination) {
      where.is_verified = pagination.is_verified;
    }

    const createdAt = this.createdAtFilter(pagination);
    if (createdAt) where.createdAt = createdAt;

    const options: FindManyOptions<Customer> = {
      where,
      select: {
        id: true,
        ci: true,
        email: true,
        name: true,
        is_verified: true,
        birthDate: true,
        billingObject: true,
        createdAt: true,
      },
    };

    const result = await paginate(
      this.customerRepository,
      options,
      pagination,
      ['name', 'email'],
    );

    //! saldos y conteos de la página en 2 consultas agrupadas (antes eran 3 por cliente)
    const customerIds = result.data.map((customer) => customer.id);
    const [balances, ticketCounts, totalBalance] = await Promise.all([
      this.walletService.getAvailableBalances(customerIds),
      this.countTicketsByCustomer(customerIds),
      this.walletService.getTotalAvailableBalance(),
    ]);

    return {
      ...result,
      totalBalance,
      data: result.data.map((customer) => ({
        ...customer,
        ticketsBought: ticketCounts.get(customer.id) ?? 0,
        availableBalance: balances.get(customer.id) ?? 0,
      })),
    };
  }

  //* ============================================================================================== */

  //! fechas en hora de Bolivia (-04:00): solo startDate = ese día, las dos = rango,
  //! solo endDate = hasta ese día (antes se ignoraba)
  private createdAtFilter({ startDate, endDate }: CustomerPaginationDto) {
    const dayStart = (date: string) => new Date(`${date}T00:00:00-04:00`);
    const dayEnd = (date: string) => new Date(`${date}T23:59:59.999-04:00`);

    if (startDate) {
      return Between(dayStart(startDate), dayEnd(endDate ?? startDate));
    }
    if (endDate) return LessThanOrEqual(dayEnd(endDate));
    return undefined;
  }

  //* ============================================================================================== */

  private async countTicketsByCustomer(
    customerIds: number[],
  ): Promise<Map<number, number>> {
    const counts = new Map<number, number>();
    if (!customerIds.length) return counts;

    const rows = await this.ticketRepository
      .createQueryBuilder('ticket')
      .select('ticket.buyerId', 'customerId')
      .addSelect('COUNT(*)', 'count')
      .where('ticket.buyerId IN (:...customerIds)', { customerIds })
      .andWhere('ticket.status IN (:...statuses)', {
        statuses: COUNTED_TICKET_STATUSES,
      })
      .groupBy('ticket.buyerId')
      .getRawMany<{ customerId: number; count: string }>();

    for (const row of rows) {
      counts.set(Number(row.customerId), Number(row.count));
    }
    return counts;
  }

  //? ============================================================================================== */
  //?                                        FindOne                                                 */
  //? ============================================================================================== */

  async findOne(id: number) {
    const customer = await this.customerRepository.findOne({
      where: { id },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    return customer;
  }

  //? ============================================================================================== */

  async findOneFull(id: number, manager?: EntityManager) {
    const repository = manager
      ? manager.getRepository(Customer)
      : this.customerRepository;

    const customer = await repository.findOne({
      where: { id, accountDeletedAt: IsNull() },
      relations: { ticketsBought: true },
    });

    if (!customer) throw new NotFoundException('Customer not found');

    const balance = await this.walletService.getAvailableBalance({
      customer,
      manager,
    });

    return {
      ...customer,
      availableBalance: balance,
    };
  }

  //? ============================================================================================== */

  async findOneForLogin(id: number) {
    const customer = await this.customerRepository.findOne({
      where: { id },
      select: {
        id: true,
        sessionToken: true,
      },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    return customer;
  }

  //? ============================================================================================== */
  //?                                        Delete                                                  */
  //? ============================================================================================== */

  //! anonimiza y marca accountDeletedAt (sin soft delete, para que ticket.buyer no llegue null):
  //!  - libera el email (unique): la persona puede volver a registrarse con Google/Apple
  //!  - no quedan datos personales (requisito de borrado de cuenta de Apple)
  //!  - sessionToken null: el token viejo deja de servir (401)
  //!  - desvincula sus pasajeros guardados (nombres y CI de terceros). Los pasajeros no se borran:
  //!    son compartidos y los usan los cajeros y los tickets
  //! los tickets conservan su historial con billingSnapshot y los pasajeros de ticket.seats
  async remove(id: number) {
    const exists = await this.customerRepository.existsBy({
      id,
      accountDeletedAt: IsNull(),
    });
    if (!exists) throw new NotFoundException('Customer not found');

    try {
      await this.customerRepository.manager.transaction(async (manager) => {
        await manager.update(Customer, id, {
          email: null,
          password: null,
          name: 'Cliente eliminado',
          ci: null,
          phone: null,
          idProvider: `deleted-${id}`,
          birthDate: null,
          billingObject: () => 'NULL', //! es `any` en la entidad: TypeORM no acepta null directo
          sessionToken: null,
          accountDeletedAt: new Date(),
        });

        //! tabla intermedia del ManyToMany (JoinTable de Customer.passengers)
        await manager
          .createQueryBuilder()
          .delete()
          .from('customer_passengers')
          .where('"customerId" = :id', { id })
          .execute();
      });

      return {
        message: 'Customer deleted successfully',
        deleted: { id },
      };
    } catch (error) {
      handleDBExceptions(error);
    }
  }
}
