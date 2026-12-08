// Nest framework
import {
  Logger,
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

// Librerías externas
import {
  In,
  Not,
  IsNull,
  Between,
  Brackets,
  MoreThan,
  DataSource,
  Repository,
  EntityManager,
  LessThanOrEqual,
  MoreThanOrEqual,
  FindOptionsWhere,
} from 'typeorm';

// Tipos (interfaces + enums)
import { StaticRoles } from 'src/auth/enums';
import { TravelStatus } from '../travels/enums';
import { BankCode } from '../bank-accounts/enums/bank-code.enum';
import { ResponseBCP } from './interfaces/response-bcp.interface';
import { BeneficiarySnapshot } from './interfaces/beneficiary-snapshot.interface';
import { DecryptGetBatchDetail } from './interfaces/decrypt-get-batch-detail.interface';
import { DecryptProcessMultiple } from './interfaces/decrypt-process-multiple.interface';
import { DecryptAuthorizedBatch } from './interfaces/decrypt-authorized-batch.interface';
import { GetBatchDetailEncrypt } from './interfaces/toEncrypt/getbatchdetail-to-encrypt.interface';
import { AuthorizedBachToEncrypt } from './interfaces/toEncrypt/authorizedbach-to-encrypt.interface';
import { ProcessMultipleToEncrypt } from './interfaces/toEncrypt/processmultiple-to-encrypt.interface';

// Constantes
import { envs } from 'src/config/environments/environments';

// DTOs
import { DiscardTransactionDto } from './dto/discard-transaction.dto';
import { TransactionTravelsPaginationDto } from './dto/transaction-travels-pagination.dto';

// Entidades
import { User } from '../users/entities/user.entity';
import { Owner } from '../owners/entities/owner.entity';
import { Travel } from '../travels/entities/travel.entity';
import { Company } from '../companies/entities/company.entity';
import { Transaction, TransactionStatus } from './entities/transaction.entity';

// Servicios / helpers
import { PaymentInProgressException } from 'src/auth/exceptions/payment-in-progress.exception';
import { PaymentAuthorizationFailedException } from 'src/auth/exceptions/payment-authorization-failed.exception';
import { PaymentResultUnknownException } from 'src/auth/exceptions/payment-result-unknown.exception';
import { CryptoService } from './crypto.service';
import { H2hError, HttpService } from './http/http.service';
import { paginate } from 'src/common/pagination/paginate';
import { boliviaDayRange } from 'src/common/helpers/bolivia-date';
import { UsersService } from '../users/users.service';

//! diccionario de códigos del manual del BCP. Objetos `as const` (no enums) porque se comparan
//! con strings que vienen del banco
const BcpResponseCode = {
  SUCCESS: '00',
  OUT_OF_TIME: '01',
  COMPANY_ERROR: '02',
  PROCESS_ERROR: '03',
  SIGNATURE_ERROR: '04',
  DECRYPT_ERROR: '05',
  ACCOUNT_ERROR: '06',
  INVALID_IP: '08',
  AUTH_ERROR: '12',
  USER_NOT_FOUND: '14',
  CONNECTION_ERROR: '16',
  VALIDATION_ERROR: '99',
} as const;

enum PaymentType {
  PROV = 'PROV',
  ACH = 'ACH',
  ODD = 'ODD',
}

enum Currency {
  BOL = 'BOL',
  USD = 'USD',
}

//! StatusOperation de GetBatchDetail. El manual del BCP (v2.0.4) no trae la lista completa:
//! "Solicitado" sale en su ejemplo, en un lote que ya estaba autorizado
export const BcpOperationStatus = {
  PROCESADO_AUTOMATICO: 'Procesado Automático',
  EN_PROCESO: 'En Proceso',
  SOLICITADO: 'Solicitado',
} as const;

//! un pago PENDING más nuevo que esto se toma como "en curso" (el request todavía puede estar
//! esperando al banco); uno más viejo, como abandonado (se cayó antes de llegar al banco)
const PENDING_IN_FLIGHT_MINUTES = 15;

//! se pueden descartar a mano (FAILED). COMPLETED no: el banco ya confirmó el pago
const DISCARDABLE_STATUSES = [
  TransactionStatus.PENDING,
  TransactionStatus.PROCESSED,
  TransactionStatus.AUTHORIZED,
  TransactionStatus.IN_PROGRESS,
];

type BankStep = 'processMultiple' | 'authorizeBatch';

//! forma de las columnas jsonb travelsSnapshot y bankErrors (en la entidad están como any[])
interface TravelSnapshotLine {
  line: number;
  travelId: number;
  amount: number;
}

interface BankErrorEntry {
  step: BankStep;
  date: Date;
  message: string;
}

interface PreparedTransaction {
  owner: Owner;
  travel: Travel;
  transaction: Transaction;
  payload: ProcessMultipleToEncrypt;
}

@Injectable()
export class TransactionsService {
  private readonly logger = new Logger(TransactionsService.name);

  constructor(
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,

    @InjectRepository(Travel)
    private readonly travelRepository: Repository<Travel>,

    @InjectRepository(Company)
    private readonly companyRepository: Repository<Company>,

    private readonly cryptoService: CryptoService,

    private readonly httpService: HttpService,

    private readonly usersService: UsersService,

    private readonly dataSource: DataSource,
  ) {}

  //? ============================================================================================== ?/
  //?                                       Process                                                  ?/
  //? ============================================================================================== ?/

  //! ProcessMultiple en 3 pasos, porque cada falla significa algo distinto:
  //!  1. cifrar: si falla, el pedido no salió → FAILED (se puede reintentar);
  //!  2. enviar: si el banco contestó con error o no hubo conexión → FAILED. Si hubo timeout o la
  //!     conexión se cortó a mitad → resultado desconocido (el lote pudo crearse);
  //!  3. descifrar: el banco contestó algo que no se pudo leer → resultado desconocido.
  //! Con resultado desconocido la transacción queda PENDING y bloquea otro pago del viaje hasta que
  //! alguien revise Cismart y la descarte (POST :transactionId/discard). Antes quedaba FAILED y se
  //! podía pagar de nuevo: si el primer lote existía, el owner podía cobrar dos veces
  async processTransaction(travelId: number) {
    const { transaction, payload } = await this.prepareTransaction(travelId);

    let encrypted: ReturnType<CryptoService['encryptProcessMultiple']>;
    try {
      encrypted = this.cryptoService.encryptProcessMultiple(payload);
    } catch (error) {
      return this.failProcessMultiple(transaction, travelId, error);
    }

    let rawResponse: ResponseBCP;
    try {
      rawResponse = await this.httpService.processMultiple(encrypted);
    } catch (error) {
      if (error instanceof H2hError && !error.outcomeUnknown) {
        return this.failProcessMultiple(transaction, travelId, error);
      }
      return this.markProcessResultUnknown(transaction, travelId, error);
    }

    let response: DecryptProcessMultiple;
    try {
      response = this.decryptResponse<DecryptProcessMultiple>(rawResponse);
    } catch (error) {
      return this.markProcessResultUnknown(transaction, travelId, error);
    }

    // VALIDAR RESPUESTA DEL BANCO
    if (response.Code !== BcpResponseCode.SUCCESS) {
      transaction.status = TransactionStatus.FAILED;
      transaction.errorMessage = response.Message;
      transaction.processResponse = response;

      return await this.transactionRepository.save(transaction);
    }

    // solo si es exitoso
    transaction.status = TransactionStatus.PROCESSED;
    transaction.transactionId = String(response.TransactionId);
    transaction.processResponse = response;
    transaction.processedAt = new Date();

    await this.transactionRepository.save(transaction);

    //! si la autorización falla, la transacción queda PROCESSED y el error sale como 400.
    //! El lote ya existe en el banco: se reintenta con POST authorize/:transactionId
    return await this.authorizeTransaction(transaction.id);
  }

  //* ============================================================================================== */

  //! el pedido no llegó al banco o el banco lo rechazó: FAILED, se puede volver a pagar
  private async failProcessMultiple(
    transaction: Transaction,
    travelId: number,
    error: unknown,
  ): Promise<never> {
    const message = this.describeError(error);

    transaction.status = TransactionStatus.FAILED;
    transaction.errorMessage = message;
    transaction.bankErrors = this.appendBankError(
      transaction,
      'processMultiple',
      message,
    );
    await this.transactionRepository.save(transaction);

    this.logger.error(
      `ProcessMultiple failed for travel ${travelId} (transaction ${transaction.id}): ${message}`,
    );
    throw new BadRequestException(`Bank communication error: ${message}`);
  }

  //* ============================================================================================== */

  //! no se sabe si el banco creó el lote: queda PENDING con el error (assertNoPaymentInFlight lo
  //! toma como pago en curso sin importar la antigüedad) hasta que se descarte
  private async markProcessResultUnknown(
    transaction: Transaction,
    travelId: number,
    error: unknown,
  ): Promise<never> {
    const message = this.describeError(error);

    transaction.errorMessage = `Unknown bank result: ${message}`;
    transaction.bankErrors = this.appendBankError(
      transaction,
      'processMultiple',
      transaction.errorMessage,
    );
    await this.transactionRepository.save(transaction);

    this.logger.error(
      `ProcessMultiple result unknown for travel ${travelId} (transaction ${transaction.id}): ${message}. Check Cismart before discarding`,
    );
    throw new PaymentResultUnknownException(transaction.id, message);
  }

  //? ============================================================================================== ?/
  //?                                       Discard                                                  ?/
  //? ============================================================================================== ?/

  //! descarta a mano un pago que no se va a completar y libera el viaje para pagarlo de nuevo
  //! (antes solo con docs/backend/descartar-transaccion-h2h.sql). Quien lo hace tiene el 2FA activo
  //! y confirma con su contraseña. ANTES hay que revisar en Cismart que el lote no esté aprobado
  //! ni pagado (si existe, rechazarlo allá): si el banco igual lo paga, el owner cobra dos veces
  async discardTransaction(
    transactionId: number,
    actor: User,
    dto: DiscardTransactionDto,
  ) {
    await this.usersService.verifyPassword(actor.id, dto.currentPassword);

    return await this.dataSource.transaction(async (manager) => {
      const transaction = await manager
        .createQueryBuilder(Transaction, 'tx')
        .setLock('pessimistic_write')
        .where('tx.id = :transactionId', { transactionId })
        .andWhere('tx.status IN (:...statuses)', {
          statuses: DISCARDABLE_STATUSES,
        })
        .getOne();

      if (!transaction) {
        throw new NotFoundException(
          'Transaction not found or it cannot be discarded',
        );
      }

      //! PENDING reciente sin error: el pedido al banco puede estar todavía esperando respuesta
      if (
        transaction.status === TransactionStatus.PENDING &&
        !transaction.bankErrors?.length &&
        transaction.createdAt > this.inFlightSince()
      ) {
        throw new ConflictException(
          'The payment request may still be in progress, try again in a few minutes',
        );
      }

      const discardedAt = new Date();

      await manager.update(Transaction, transaction.id, {
        status: TransactionStatus.FAILED,
        errorMessage: `Discarded manually: ${dto.reason}`,
        discardedAt,
        discardReason: dto.reason,
        discardedBy: { id: actor.id },
      });

      //! solo hace algo si el viaje figuraba pagado con esta transacción (AUTHORIZED / IN_PROGRESS)
      const { affected } = await manager
        .createQueryBuilder()
        .update(Travel)
        .set({ isPaid: false, paidAt: null, transaction: () => 'NULL' })
        .where('"transactionId" = :transactionId', { transactionId })
        .execute();

      this.logger.warn(
        `Transaction ${transaction.id} (bank batch ${transaction.transactionId ?? '-'}) discarded by user ${actor.id} from ${transaction.status}: ${dto.reason}`,
      );

      return {
        message: 'Transaction discarded successfully',
        transactionId: transaction.id,
        previousStatus: transaction.status,
        travelReleased: (affected ?? 0) > 0,
        discardedAt,
      };
    });
  }

  //? ============================================================================================== ?/
  //?                                    Authorized                                                  ?/
  //? ============================================================================================== ?/

  //! solo escribe columnas puntuales (update, no save): si dos reintentos corren a la vez, el que
  //! falla no puede volver a PROCESSED una transacción que el otro ya dejó AUTHORIZED
  async authorizeTransaction(transactionId: number) {
    const transaction = await this.transactionRepository.findOne({
      where: {
        id: transactionId,
        status: TransactionStatus.PROCESSED,
        transactionId: Not(IsNull()),
      },
    });

    if (!transaction) {
      throw new NotFoundException('Transaction Not Found');
    }

    const transactionsId = [Number(transaction.transactionId)];

    await this.transactionRepository.update(transaction.id, {
      authorizeRequest: { transactionsId },
    });

    let response: DecryptAuthorizedBatch;

    try {
      response = await this.authorizedBatch(transactionsId);
    } catch (error) {
      const message = this.describeError(error);
      await this.recordBankError(
        transaction,
        'authorizeBatch',
        `Authorize error: ${message}`,
      );
      throw new PaymentAuthorizationFailedException(
        transaction.id,
        `Authorize error: ${message}`,
      );
    }

    if (response.Code !== BcpResponseCode.SUCCESS) {
      await this.recordBankError(
        transaction,
        'authorizeBatch',
        response.Message,
        response,
      );
      throw new PaymentAuthorizationFailedException(
        transaction.id,
        response.Message,
      );
    }

    // =====================================================
    // SUCCESS
    // =====================================================

    const authorizedAt = new Date();

    await this.transactionRepository.update(
      { id: transaction.id, status: TransactionStatus.PROCESSED },
      {
        status: TransactionStatus.AUTHORIZED,
        authorizedAt,
        //! columna jsonb tipada como any en la entidad (no se cambia: la usa TransactionsBatchService):
        //! TypeORM no acepta una interfaz en update() sin el cast
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        authorizeResponse: response as Transaction['authorizeResponse'],
      },
    );

    transaction.status = TransactionStatus.AUTHORIZED;
    transaction.authorizedAt = authorizedAt;
    transaction.authorizeResponse = response;

    const snapshot = this.firstSnapshotLine(transaction);

    if (snapshot) {
      await this.travelRepository.update(snapshot.travelId, {
        isPaid: true,
        paidAt: authorizedAt,
        transaction,
      });
    }

    return transaction;
  }

  //? ============================================================================================== ?/
  //?                                    Get_Detail                                                  ?/
  //? ============================================================================================== ?/

  async verifyTransaction(transactionId: number) {
    const transaction = await this.transactionRepository.findOne({
      where: {
        id: transactionId,
        status: In([
          TransactionStatus.AUTHORIZED,
          TransactionStatus.IN_PROGRESS,
        ]),
      },
    });

    if (!transaction) {
      throw new NotFoundException('Transaction Not Found');
    }

    if (!transaction.transactionId) {
      throw new BadRequestException('Transaction without bank ID');
    }

    // =====================================================
    // Request
    // =====================================================

    const transactionsId = [Number(transaction.transactionId)];

    transaction.batchDetailRequest = {
      transactionsId,
    };

    await this.transactionRepository.save(transaction);

    // =====================================================
    // Consultar banco
    // =====================================================

    const response = await this.getBatchDetail(transactionsId);

    if (response.Code !== BcpResponseCode.SUCCESS) {
      throw new BadRequestException(response.Message);
    }

    const result = response.Result?.[0];

    if (!result) {
      throw new BadRequestException('Bank result not found');
    }

    const snapshot = this.firstSnapshotLine(transaction);

    if (!snapshot) {
      throw new BadRequestException('Snapshot not found');
    }

    const payment =
      result.Spreadsheet?.FormProvidersPayments?.[0] ||
      result.Spreadsheet?.FormAchPayments?.[0];

    if (!payment) {
      throw new BadRequestException('Payment not found');
    }

    const travel = await this.travelRepository.findOne({
      where: {
        id: snapshot.travelId,
      },
    });

    if (!travel) {
      throw new NotFoundException('Travel Not Found');
    }

    // =====================================================
    // Status del banco
    // =====================================================

    const statusOperation = String(result.StatusOperation || '').trim();
    //! rechazo por línea de pago (p. ej. ACH "RA01 -> Cuenta no existe pago."): null si no hay
    const lineStatus = String(payment.OperationStatusDescription ?? '').trim();

    //! paidAt es la fecha del pago (la autorización): una verificación no la pisa
    const markTravelPaid = () =>
      this.travelRepository.update(travel.id, {
        isPaid: true,
        paidAt: travel.paidAt ?? new Date(),
        transaction,
      });

    if (statusOperation === BcpOperationStatus.PROCESADO_AUTOMATICO) {
      await markTravelPaid();

      transaction.status = TransactionStatus.COMPLETED;
      transaction.completedAt = new Date();
    } else if (
      statusOperation === BcpOperationStatus.EN_PROCESO ||
      statusOperation === BcpOperationStatus.SOLICITADO
    ) {
      await markTravelPaid();

      transaction.status = TransactionStatus.IN_PROGRESS;
    } else {
      //! estado desconocido: NO se marca FAILED ni se desmarca el viaje. Antes todo lo que no era
      //! "Procesado Automático"/"En Proceso" (incluido "Solicitado") dejaba isPaid = false y
      //! habilitaba un segundo pago. Un rechazo real se descarta a mano
      //! (docs/backend/descartar-transaccion-h2h.sql) después de revisarlo en Cismart
      this.logger.warn(
        `Unknown BCP StatusOperation "${statusOperation}" for transaction ${transaction.id} (bank batch ${transaction.transactionId}); status left as ${transaction.status}`,
      );
    }

    if (lineStatus && transaction.status !== TransactionStatus.COMPLETED) {
      transaction.errorMessage = `Bank payment status: ${lineStatus}`;
      this.logger.warn(
        `Transaction ${transaction.id} (bank batch ${transaction.transactionId}) payment line status: ${lineStatus}`,
      );
    }

    transaction.batchDetailResponse = result;
    await this.transactionRepository.save(transaction);
    return transaction;
  }

  //? ============================================================================================== ?/
  //? ============================================================================================== ?/

  private async prepareTransaction(
    travelId: number,
  ): Promise<PreparedTransaction> {
    return await this.dataSource.transaction(async (manager) => {
      // =====================================================
      // Bloquear travel y evitar doble pago
      // =====================================================

      //! lock del viaje: dos pedidos a la vez (doble clic) se encolan acá y el segundo ve la
      //! transacción del primero. isPaid recién cambia al autorizar, así que no alcanzaba
      const lockedTravel = await manager
        .createQueryBuilder(Travel, 'travel')
        .setLock('pessimistic_write')
        .where('travel.id = :travelId', { travelId })
        .andWhere('travel.travel_status = :status', {
          status: TravelStatus.CLOSED,
        })
        .andWhere('travel.enabled = true')
        .andWhere('travel.isPaid = false')
        .getOne();

      if (!lockedTravel) {
        throw new NotFoundException('Travel Not Found');
      }

      await this.assertNoPaymentInFlight(travelId, manager);

      // =====================================================
      // Buscar travel
      // =====================================================

      const travel = await manager.findOne(Travel, {
        where: { id: travelId },
        relations: {
          company: true,
          owner: {
            bankAccount: true,
            users: true,
          },
          bus: {
            owner: {
              bankAccount: true,
              users: true,
            },
          },
        },
      });

      if (!travel) {
        throw new NotFoundException('Travel Not Found');
      }

      // =====================================================
      // Owner
      // =====================================================

      //! se le paga al dueño del viaje (fijado al crearlo), no al dueño actual del bus.
      //! fallback a bus.owner solo para viajes previos al backfill de travels.ownerId
      const owner = travel.owner ?? travel.bus?.owner;

      if (!owner) {
        throw new NotFoundException('Owner Not Found');
      }

      // =====================================================
      // Validaciones bancarias
      // =====================================================

      if (!owner.bankAccount) {
        throw new NotFoundException('Bank Account Not Found');
      }

      if (!owner.bankAccount.account) {
        throw new NotFoundException('Bank Account Number Not Found');
      }

      // =====================================================
      // Monto
      // =====================================================

      const amount = Number(travel.net_to_company);
      if (amount <= 0) {
        throw new BadRequestException('The deposit amount cannot be 0');
      }

      // =====================================================
      // Crear transaction
      // =====================================================

      const transaction = manager.create(Transaction, {
        totalAmount: amount.toString(),
        status: TransactionStatus.PENDING,

        travelsSnapshot: [
          {
            line: 1,
            travelId: travel.id,
            amount,
          },
        ],

        beneficiarySnapshot: this.buildBeneficiarySnapshot(owner),
      });

      await manager.save(transaction);

      // =====================================================
      // Payload
      // =====================================================

      const payload = this.buildProcessPayload(owner, travel);

      transaction.processRequest = payload;
      await manager.save(transaction);

      return { owner, travel, transaction, payload };
    });
  }

  //? ============================================================================================== ?/
  //? ============================================================================================== ?/

  //! bloquea un pago nuevo si el viaje ya tiene uno:
  //! - AUTHORIZED / IN_PROGRESS / COMPLETED: pagado o en camino;
  //! - PROCESSED, sin importar la antigüedad: el lote existe en el banco sin autorizar. Crear otro
  //!   dejaba dos lotes vivos (el viejo se puede aprobar en Cismart = owner cobra dos veces).
  //!   Se reintenta con POST authorize/:transactionId o se descarta a mano
  //!   (docs/backend/descartar-transaccion-h2h.sql);
  //! - PENDING de los últimos PENDING_IN_FLIGHT_MINUTES: un request todavía esperando al banco.
  //! - PENDING con error (resultado desconocido, ver markProcessResultUnknown), sin importar la
  //!   antigüedad: se descarta con POST :transactionId/discard después de revisar Cismart.
  private async assertNoPaymentInFlight(
    travelId: number,
    manager: EntityManager,
  ): Promise<void> {
    const inFlightSince = this.inFlightSince();

    const existing = await manager
      .createQueryBuilder(Transaction, 'tx')
      .where('tx.travelsSnapshot @> CAST(:snapshot AS jsonb)', {
        snapshot: JSON.stringify([{ travelId }]),
      })
      .andWhere(
        new Brackets((qb) => {
          qb.where('tx.status IN (:...blocking)', {
            blocking: [
              TransactionStatus.PROCESSED,
              TransactionStatus.AUTHORIZED,
              TransactionStatus.IN_PROGRESS,
              TransactionStatus.COMPLETED,
            ],
          }).orWhere(
            'tx.status = :pending AND (tx.createdAt > :inFlightSince OR tx.bankErrors IS NOT NULL)',
            { pending: TransactionStatus.PENDING, inFlightSince },
          );
        }),
      )
      .orderBy('tx.id', 'DESC')
      .getOne();

    if (existing) {
      throw new PaymentInProgressException(
        travelId,
        existing.id,
        existing.status,
      );
    }
  }

  //? ============================================================================================== ?/
  //? ============================================================================================== ?/

  //! mismos datos con los que se arma el payload del banco
  private buildBeneficiarySnapshot(owner: Owner): BeneficiarySnapshot {
    const { bankAccount } = owner;

    return {
      ownerId: owner.id,
      ownerName: owner.name,
      bankCode: bankAccount.bankCode,
      account: bankAccount.account,
      titularName: bankAccount.titularName,
      documentType: bankAccount.documentType,
      documentNumber: bankAccount.documentNumber,
      documentExtension: bankAccount.documentExtension,
      branchOfficeId: bankAccount.branchOfficeId,
    };
  }

  //? ============================================================================================== ?/
  //? ============================================================================================== ?/

  private buildProcessPayload(
    owner: Owner,
    travel: Travel,
  ): ProcessMultipleToEncrypt {
    const isBcp = owner.bankAccount.bankCode === BankCode.BANCO_DE_CREDITO;
    const amount = Number(travel.net_to_company);

    return {
      documentNumber: envs.H2H_PROCESS_DOC_NUMBER,
      documentType: envs.H2H_DOC_TYPE,
      documentExtension: envs.H2H_PROCESS_DOC_EXTENSION,
      documentComplement: '',
      amount,
      currency: Currency.BOL,
      fundSource: 'Venta pasajes',
      fundDestination: `Pago a ${owner.name}`,
      sourceAccount: envs.H2H_SOURCE_ACCOUNT,
      sourceCurrency: Currency.BOL,
      description: `Pago automático travel ${travel.id}`,
      sendVouchers: envs.H2H_VOUCHER_EMAIL,
      cismartApprovers: [
        {
          idc: envs.H2H_APPROVER_IDC,
          type: 1,
        },
      ],

      spreadsheet: {
        formProvidersPayments: isBcp
          ? [
              {
                paymentType: PaymentType.PROV,
                line: 1,
                accountNumber: owner.bankAccount.account,
                glossPayment: `Pago travel ${travel.id}`,
                amount,
                documentType: owner.bankAccount.documentType,
                documentNumber: owner.bankAccount.documentNumber,
                documentExtension: owner.bankAccount.documentExtension,
                firstDetail: `Travel ID: ${travel.id}`,
                secondDetails: '',
                mail: owner.users?.[0]?.email || '',
              },
            ]
          : [],
        formAchPayments: !isBcp
          ? [
              {
                paymentType: PaymentType.ACH,
                line: 1,
                accountNumber: owner.bankAccount.account,
                titularName: owner.bankAccount.titularName,
                amount,
                branchOfficeId: owner.bankAccount.branchOfficeId,
                firstDetail: `Travel ID: ${travel.id}`,
                mail: owner.users?.[0]?.email || '',
                bankId: owner.bankAccount.bankCode,
                documentNumber: owner.bankAccount.documentNumber,
                documentType: owner.bankAccount.documentType,
                documentExtension: owner.bankAccount.documentExtension,
                documentComplement: '',
              },
            ]
          : [],
      },
    };
  }

  //* ============================================================================================== */

  private inFlightSince(): Date {
    return new Date(Date.now() - PENDING_IN_FLIGHT_MINUTES * 60 * 1000);
  }

  //? ============================================================================================== ?/
  //?                              Authorized_Batch                                                  ?/
  //? ============================================================================================== ?/

  private async authorizedBatch(
    transactionsId: number[],
  ): Promise<DecryptAuthorizedBatch> {
    const payload: AuthorizedBachToEncrypt = {
      TransactionsId: transactionsId,
      UserIp: envs.H2H_USER_IP,
      documentNumber: envs.H2H_SIGNER_DOC_NUMBER,
      documentType: envs.H2H_DOC_TYPE,
      documentExtension: envs.H2H_AUTH_DOC_EXTENSION,
      documentComplement: '',
      type: '1',
    };

    const encrypted = this.cryptoService.encryptAuthorizedBatch(payload);

    const response = await this.httpService.authorizedBatch(encrypted);

    return this.decryptResponse<DecryptAuthorizedBatch>(response);
  }

  //? ============================================================================================== ?/
  //?                              Get_Batch_Detail                                                  ?/
  //? ============================================================================================== ?/

  private async getBatchDetail(
    transactionsId: number[],
  ): Promise<DecryptGetBatchDetail> {
    const payload: GetBatchDetailEncrypt = {
      documentNumber: envs.H2H_SIGNER_DOC_NUMBER,
      documentType: envs.H2H_DOC_TYPE,
      documentExtension: envs.H2H_AUTH_DOC_EXTENSION,
      documentComplement: '',
      transactionsId: transactionsId,
    };

    const encrypted = this.cryptoService.encryptGetBatchDetail(payload);

    const response = await this.httpService.getBatchDetail(encrypted);

    return this.decryptResponse<DecryptGetBatchDetail>(response);
  }

  //? ============================================================================================== ?/
  //?                              Decrypt Response Helper                                           ?/
  //? ============================================================================================== ?/

  private decryptResponse<T extends { Code: string; Message: string }>(
    response: ResponseBCP,
  ): T {
    if (!response) {
      throw new Error('Respuesta del banco es null o undefined');
    }

    if (response.isOk === true) {
      if (!response.body) {
        throw new Error('Respuesta exitosa sin body para desencriptar');
      }
      return this.cryptoService.decryptData<T>(response.body);
    }

    if (response.isOk === false) {
      if (!response.message) {
        throw new Error('Respuesta de error sin message para desencriptar');
      }

      const decrypted = this.cryptoService.decryptData<
        string | { Code?: string; Message?: string; message?: string }
      >(response.message);

      if (typeof decrypted === 'string') {
        return {
          Code: 'ERROR',
          Message: decrypted,
        } as T;
      }

      //! el resto de la respuesta va primero: si viniera Code/Message undefined, no pisa los defaults
      return {
        ...decrypted,
        Code: decrypted.Code || 'ERROR',
        Message: decrypted.Message || decrypted.message || 'Error desconocido',
      } as T;
    }

    throw new Error(`Estado de respuesta inválido: ${String(response.isOk)}`);
  }

  //? ============================================================================================== ?/
  //?                              Bank error helpers                                                ?/
  //? ============================================================================================== ?/

  private appendBankError(
    transaction: Transaction,
    step: BankStep,
    message: string,
  ): BankErrorEntry[] {
    const previous = (transaction.bankErrors ?? []) as BankErrorEntry[];
    return [...previous, { step, date: new Date(), message }];
  }

  //! un viaje por transacción: la primera línea del snapshot es el viaje pagado
  private firstSnapshotLine(
    transaction: Transaction,
  ): TravelSnapshotLine | undefined {
    return (
      transaction.travelsSnapshot as TravelSnapshotLine[] | undefined
    )?.[0];
  }

  //! solo escribe errorMessage/bankErrors (y la respuesta del banco si la hay); el status no se toca
  private async recordBankError(
    transaction: Transaction,
    step: BankStep,
    message: string,
    authorizeResponse?: DecryptAuthorizedBatch,
  ) {
    transaction.errorMessage = message;
    transaction.bankErrors = this.appendBankError(transaction, step, message);

    await this.transactionRepository.update(transaction.id, {
      errorMessage: transaction.errorMessage,
      bankErrors: transaction.bankErrors,
      ...(authorizeResponse
        ? {
            //! mismo cast que en authorizeTransaction
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
            authorizeResponse:
              authorizeResponse as Transaction['authorizeResponse'],
          }
        : {}),
    });

    this.logger.error(
      `${step} failed for transaction ${transaction.id} (bank batch ${transaction.transactionId}): ${message}`,
    );
  }

  private describeError(error: unknown): string {
    if (error instanceof H2hError) {
      return `${error.message} (state ${error.state})`;
    }
    return error instanceof Error ? error.message : String(error);
  }

  //? ============================================================================================== ?/
  //?                                    FindAll_Companies                                           ?/
  //? ============================================================================================== ?/

  async findAllCompanies() {
    const companies = await this.companyRepository.find({
      where: {
        users: { rol: { name: StaticRoles.COMPANY_ADMIN } },
      },
      relations: { bankAccount: true, users: true },
    });

    const debts = await this.companyRepository
      .createQueryBuilder('company')
      .select('company.id', 'companyId')
      .addSelect('COALESCE(SUM(travel.net_to_company), 0)', 'currentDebt')
      .leftJoin(
        'company.travels',
        'travel',
        'travel.isPaid = :isPaid AND travel.travel_status = :status',
        { isPaid: false, status: TravelStatus.CLOSED },
      )
      .groupBy('company.id')
      .getRawMany<{ companyId: number; currentDebt: string }>();

    const debtMap = new Map<number, number>(
      debts.map((d) => [d.companyId, parseFloat(d.currentDebt)]),
    );

    const lastPaidDates = await this.companyRepository
      .createQueryBuilder('company')
      .select('company.id', 'companyId')
      .addSelect('MAX(travel.paidAt)', 'lastPaidAt')
      .leftJoin('company.travels', 'travel', 'travel.isPaid = :isPaid', {
        isPaid: true,
      })
      .groupBy('company.id')
      .getRawMany<{ companyId: number; lastPaidAt: Date | null }>();

    const lastPaidMap = new Map<number, Date | null>(
      lastPaidDates.map((d) => [d.companyId, d.lastPaidAt ?? null]),
    );

    return companies.map((company) => ({
      ...company,
      currentDebt: debtMap.get(company.id) ?? 0,
      lastPaidAt: lastPaidMap.get(company.id) ?? null,
    }));
  }

  //? ============================================================================================== ?/
  //?                                      FindAll_Travels                                           ?/
  //? ============================================================================================== ?/

  //! sin expirar tickets: net_to_company recién se calcula al cerrar el viaje, así que este listado
  //! solo trae viajes cerrados y las reservas vencidas no cambian nada. Antes expiraba los tickets
  //! de TODOS los viajes de la BD (una query por viaje) en cada llamada
  async findAllTravels(
    pagination: TransactionTravelsPaginationDto,
    companyId: number,
  ) {
    const {
      status,
      isPaid,
      endDate,
      startDate,
      depositEndDate,
      depositStartDate,
      origin_placeId,
      destination_placeId,
    } = pagination;

    const where: FindOptionsWhere<Travel> = {
      company: { id: companyId },
      net_to_company: MoreThan('0'),
    };

    //! Pagados
    if (isPaid != undefined) {
      where.isPaid = isPaid;
    }

    //! status
    if (status) {
      where.travel_status = status;
    }

    if (origin_placeId || destination_placeId) {
      where.route = {
        //! origen
        officeOrigin: origin_placeId
          ? { place: { id: origin_placeId } }
          : undefined,
        //! Destino
        officeDestination: destination_placeId
          ? { place: { id: destination_placeId } }
          : undefined,
      };
    }

    //! Por dia
    if (startDate && !endDate) {
      const start = new Date(`${startDate}T00:00:00-04:00`);
      const end = new Date(`${startDate}T23:59:59.999-04:00`);
      where.departure_time = Between(start, end);
    }

    //! Entre dos fechas
    if (startDate && endDate) {
      const from = new Date(`${startDate}T00:00:00-04:00`);
      const to = new Date(`${endDate}T23:59:59.999-04:00`);
      where.departure_time = Between(from, to);
    }

    //! Fecha del depósito (arqueo contra el banco): paidAt es la fecha de autorización del pago,
    //! la misma que muestra el listado. Un viaje sin pagar no tiene paidAt y queda fuera
    const depositFrom = depositStartDate
      ? boliviaDayRange(depositStartDate).start
      : undefined;
    const depositTo = depositEndDate
      ? boliviaDayRange(depositEndDate).end
      : undefined;

    if (depositFrom && depositTo) {
      where.paidAt = Between(depositFrom, depositTo);
    } else if (depositFrom) {
      where.paidAt = MoreThanOrEqual(depositFrom);
    } else if (depositTo) {
      where.paidAt = LessThanOrEqual(depositTo);
    }

    return await paginate(
      this.travelRepository,
      {
        where,
        order: { id: 'DESC' },
        relations: {
          transaction: true,
          owner: { bankAccount: true }, //! a quién se le paga (o se le pagó) este viaje
          bus: { owner: { bankAccount: true } },
        },
      },
      pagination,
    );
  }
}
