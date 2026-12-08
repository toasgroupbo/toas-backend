import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';

import { handleDBExceptions } from 'src/common/helpers/handleDBExceptions';

import { Staff } from './entities/staff.entity';
import { Company } from '../companies/entities/company.entity';

@Injectable()
export class StaffService {
  constructor(
    @InjectRepository(Staff)
    private readonly staffRepository: Repository<Staff>,
  ) {}

  //? ============================================================================================== */
  //?                                  CreateOrFind                                                  */
  //? ============================================================================================== */

  async createOrFind(
    dto: { name: string; ci: string; phone?: string },
    company: Company,
    manager: EntityManager,
  ): Promise<Staff> {
    const repository = manager.getRepository(Staff);

    try {
      //! Buscar staff por CI. El staff es uno solo por CI para todas las empresas (a propósito:
      //! una persona = un CI); el último que lo edita corrige el nombre y los viajes guardan su foto
      let staff = await repository.findOne({
        where: { ci: dto.ci },
      });

      //! Si no existe, crearlo con INSERT ... ON CONFLICT DO NOTHING (ci es unique): si dos viajes
      //! se crean a la vez con el mismo chofer nuevo, el segundo ya no falla con 409
      if (!staff) {
        await repository
          .createQueryBuilder()
          .insert()
          .into(Staff)
          .values({ name: dto.name, ci: dto.ci, phone: dto.phone })
          .orIgnore()
          .execute();

        staff = await repository.findOneOrFail({ where: { ci: dto.ci } });
      }

      //! actualizar nombre y teléfono si cambiaron. Antes el teléfono nuevo se ignoraba cuando
      //! el nombre era el mismo
      const phoneChanged = !!dto.phone && dto.phone !== staff.phone;
      if (staff.name !== dto.name || phoneChanged) {
        staff.name = dto.name;
        if (dto.phone) staff.phone = dto.phone;
        await repository.save(staff);
      }

      //! Vincular staff a la company (si no está ya vinculado)
      const companyWithStaff = await manager.findOne(Company, {
        where: { id: company.id },
        relations: { staff: true },
      });

      if (companyWithStaff) {
        const alreadyLinked = companyWithStaff.staff.some(
          (s) => s.ci === dto.ci,
        );
        if (!alreadyLinked) {
          companyWithStaff.staff.push(staff);
          await manager.save(Company, companyWithStaff);
        }
      }

      return staff;
    } catch (error) {
      handleDBExceptions(error);
      throw error;
    }
  }

  //? ============================================================================================== */
  //?                                       FindOne                                                  */
  //? ============================================================================================== */

  async findOne(ci: string, companyId: number) {
    const staff = await this.staffRepository.findOne({
      where: { ci, companies: { id: companyId } },
    });
    if (!staff) throw new NotFoundException('Staff not found');

    return staff;
  }
}
