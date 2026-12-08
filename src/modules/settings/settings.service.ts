// Nest framework
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

// Librerías externas
import { EntityManager, Repository } from 'typeorm';

// DTOs
import { CreateSettingDto, UpdateSettingDto } from './dto';

// Entidades
import {
  Setting,
  DEFAULT_PURCHASE_ATTEMPTS,
  DEFAULT_WALLET_VALIDITY_DAYS,
  DEFAULT_PURCHASE_LOCK_MINUTES,
} from './entities/setting.entity';

// Servicios / helpers
import { handleDBExceptions } from 'src/common/helpers/handleDBExceptions';

@Injectable()
export class SettingsService {
  constructor(
    @InjectRepository(Setting)
    private readonly settingRepository: Repository<Setting>,
  ) {}

  //? ============================================================================================== */
  //?                                        Create                                                  */
  //? ============================================================================================== */

  async create(dto: CreateSettingDto) {
    try {
      const newSetting = this.settingRepository.create(dto);
      return await this.settingRepository.save(newSetting);
    } catch (error) {
      handleDBExceptions(error);
    }
  }

  //? ============================================================================================== */
  //?                                       FindOne                                                  */
  //? ============================================================================================== */

  //! hay una sola fila: siempre la de menor id (antes era "la primera" sin orden)
  async findOne() {
    const [setting] = await this.settingRepository.find({
      order: { id: 'ASC' },
      take: 1,
    });
    return setting;
  }

  //? ============================================================================================== */
  //?                                        Update                                                  */
  //? ============================================================================================== */

  async update(dto: UpdateSettingDto) {
    //! si la tabla está vacía crea la fila (antes daba 500; el POST está comentado)
    const setting = (await this.findOne()) ?? this.settingRepository.create({});

    //! fecha por campo: el panel actualiza fila por fila y muestra cuándo cambió cada una
    const now = new Date().toISOString();
    const updatedFields = { ...(setting.updatedFields ?? {}) };
    for (const [field, value] of Object.entries(dto)) {
      if (value !== undefined) updatedFields[field] = now;
    }

    try {
      Object.assign(setting, dto, { updatedFields });
      return await this.settingRepository.save(setting);
    } catch (error) {
      handleDBExceptions(error);
    }
  }

  //? ============================================================================================== */
  //?                                  Parámetros de la app                                          */
  //? ============================================================================================== */

  //! los que aplica la API de la app (penalizaciones y billetera). Con manager, lee dentro de
  //! la transacción de quien llama. Sin fila: los valores por defecto (los de antes)
  async getAppParams(manager?: EntityManager) {
    const repository =
      manager?.getRepository(Setting) ?? this.settingRepository;

    const [setting] = await repository.find({
      select: {
        id: true,
        purchase_attempts: true,
        purchase_lock_minutes: true,
        wallet_validity_days: true,
      },
      order: { id: 'ASC' },
      take: 1,
    });

    return {
      purchaseAttempts: setting?.purchase_attempts ?? DEFAULT_PURCHASE_ATTEMPTS,
      purchaseLockMinutes:
        setting?.purchase_lock_minutes ?? DEFAULT_PURCHASE_LOCK_MINUTES,
      walletValidityDays:
        setting?.wallet_validity_days ?? DEFAULT_WALLET_VALIDITY_DAYS,
    };
  }
}
