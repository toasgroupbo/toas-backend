// Nest framework
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

// Librerías externas
import { Repository } from 'typeorm';

// DTOs
import { CreateBankAccountDto, UpdateBankAccountDto } from './dto';

// Entidades
import { BankAccount } from './entities/bank-account.entity';

// Servicios / helpers
import { handleDBExceptions } from 'src/common/helpers/handleDBExceptions';

//! sin uso hoy: los endpoints de BankAccountsController están comentados (ver el controller).
//! Se deja para poder volver a habilitarlos
@Injectable()
export class BankAccountsService {
  constructor(
    @InjectRepository(BankAccount)
    private readonly bankAccountRepository: Repository<BankAccount>,
  ) {}

  //? ============================================================================================== */
  //?                                        Create                                                  */
  //? ============================================================================================== */

  async create(dto: CreateBankAccountDto) {
    try {
      const newBankAccount = this.bankAccountRepository.create(dto);
      return await this.bankAccountRepository.save(newBankAccount);
    } catch (error) {
      handleDBExceptions(error);
    }
  }

  //? ============================================================================================== */
  //?                                        FindAll                                                 */
  //? ============================================================================================== */

  async findAll() {
    const bankAccounts = await this.bankAccountRepository.find({});
    return bankAccounts;
  }

  //? ============================================================================================== */
  //?                                        FindOne                                                 */
  //? ============================================================================================== */

  async findOne(id: number) {
    const bankAccount = await this.bankAccountRepository.findOne({
      where: { id },
    });

    if (!bankAccount) throw new NotFoundException('Bank Account not found');

    return bankAccount;
  }

  //? ============================================================================================== */
  //?                                        Update                                                  */
  //? ============================================================================================== */

  async update(id: number, dto: UpdateBankAccountDto) {
    const bankAccount = await this.findOne(id);
    try {
      Object.assign(bankAccount, dto);
      return await this.bankAccountRepository.save(bankAccount);
    } catch (error) {
      handleDBExceptions(error);
    }
  }

  //? ============================================================================================== */
  //?                                        Delete                                                  */
  //? ============================================================================================== */

  /* async remove(id: number) {
    const bankAccount = await this.findOne(id);
    try {
      await this.bankAccountRepository.softRemove(bankAccount);
      return {
        message: 'Bank Account deleted successfully',
        deleted: bankAccount,
      };
    } catch (error) {
      handleDBExceptions(error);
    }
  } */
}
