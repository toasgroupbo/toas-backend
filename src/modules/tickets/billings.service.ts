// Nest framework
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

// Librerías externas
import { EntityManager, Repository } from 'typeorm';

// DTOs
import { BillingDto } from './dto';

// Entidades
import { Billing } from './entities/billing.entity';

// Servicios / helpers
import { handleDBExceptions } from 'src/common/helpers/handleDBExceptions';

@Injectable()
export class BillingsService {
  constructor(
    @InjectRepository(Billing)
    private readonly billingRepository: Repository<Billing>,
  ) {}

  //? ============================================================================================== */
  //?                              Create_Or_Update                                                  */
  //? ============================================================================================== */

  //! una fila por CI, compartida entre ventas: si cambia el nombre se pisa.
  //! por eso cada ticket guarda su propia copia en billingSnapshot
  async createOrUpdateBilling(
    dto: BillingDto,
    manager?: EntityManager,
  ): Promise<Billing> {
    const repo = manager
      ? manager.getRepository(Billing)
      : this.billingRepository;

    try {
      let billing = await repo.findOne({
        where: { ci: dto.ci },
      });

      if (billing) {
        billing = repo.merge(billing, dto);
      } else {
        billing = repo.create(dto);
      }

      return await repo.save(billing);
    } catch (error) {
      handleDBExceptions(error);
      throw error; //! inalcanzable (handleDBExceptions siempre lanza); TS no lo sabe sin el tipo never
    }
  }

  //? ============================================================================================== */
  //?                                       FindOne                                                  */
  //? ============================================================================================== */

  async findOne(ci: string) {
    return await this.billingRepository.findOneBy({ ci });
  }
}
