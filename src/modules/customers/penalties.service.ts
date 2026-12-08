import { Injectable, ForbiddenException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';

import { Penalty } from './entities/penalty.entity';
import { Customer } from './entities/customer.entity';

import { SettingsService } from '../settings/settings.service';

//! los intentos y los minutos de bloqueo se configuran en Settings (panel super admin).
//! La ventana sigue fija
const WINDOW_HOURS = 1;

@Injectable()
export class PenaltiesService {
  constructor(
    @InjectRepository(Penalty)
    private readonly penaltyRepository: Repository<Penalty>,

    private readonly settingsService: SettingsService,
  ) {}

  //? ============================================================================================== */
  //?                          Validar_Penalizacion                                                  */
  //? ============================================================================================== */

  async validateReservation(customer: Customer) {
    const penalty = await this.getOrCreate(customer);
    const now = new Date();

    if (penalty.blockedUntil && penalty.blockedUntil > now) {
      throw new ForbiddenException(
        `Client penalized up to ${penalty.blockedUntil.toISOString()}`,
      );
    }
  }

  //? ============================================================================================== */
  //?                        Registrar_Penaliazcion                                                  */
  //? ============================================================================================== */

  async registerFailure(customer: Customer, manager?: EntityManager) {
    const repository = manager
      ? manager.getRepository(Penalty)
      : this.penaltyRepository;

    const penalty = await this.getOrCreate(customer, manager);
    const now = new Date();

    const blockExpired =
      penalty.blockedUntil !== null && penalty.blockedUntil <= now;
    const windowExpired =
      !penalty.windowStartedAt ||
      this.isWindowExpired(penalty.windowStartedAt, now);

    if (windowExpired || blockExpired) {
      penalty.failedCount = 0;
      penalty.windowStartedAt = now;
      penalty.blockedUntil = null;
    }

    penalty.failedCount += 1;

    // ¿Llega al límite?

    //! un cambio en Settings se aplica desde el próximo fallo; un bloqueo ya puesto no cambia
    const { purchaseAttempts, purchaseLockMinutes } =
      await this.settingsService.getAppParams(manager);

    if (penalty.failedCount >= purchaseAttempts) {
      penalty.blockedUntil = this.addMinutes(now, purchaseLockMinutes);
    }

    await repository.save(penalty);
  }

  //? ============================================================================================== */
  //?                                       Helpers                                                  */
  //? ============================================================================================== */

  private async getOrCreate(customer: Customer, manager?: EntityManager) {
    const repository = manager
      ? manager.getRepository(Penalty)
      : this.penaltyRepository;

    let penalty = await repository.findOne({
      where: { customer: { id: customer.id } },
    });

    if (!penalty) {
      penalty = repository.create({
        customer,
        failedCount: 0,
        windowStartedAt: new Date(),
      });
      await repository.save(penalty);
    }

    return penalty;
  }

  //? ============================================================================================== */

  private isWindowExpired(start: Date, now: Date): boolean {
    return now.getTime() - start.getTime() > WINDOW_HOURS * 60 * 60 * 1000;
  }

  //? ============================================================================================== */

  private addMinutes(date: Date, minutes: number): Date {
    return new Date(date.getTime() + minutes * 60 * 1000);
  }
}
