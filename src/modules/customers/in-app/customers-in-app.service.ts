// Nest framework
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

// Librerías externas
import { Repository } from 'typeorm';

// DTOs
import { UpdateCustomerDto } from '../dto';

// Entidades
import { Customer } from '../entities/customer.entity';

// Servicios / helpers
import { handleDBExceptions } from 'src/common/helpers/handleDBExceptions';
import { PassengersService } from '../passengers.service';

@Injectable()
export class CustomersInAppService {
  constructor(
    @InjectRepository(Customer)
    private readonly customerRepository: Repository<Customer>,
    private readonly passengersService: PassengersService,
  ) {}

  //? ============================================================================================== */
  //?                                        Me                                                      */
  //? ============================================================================================== */

  async me(customer: Customer) {
    const customerEntity = await this.customerRepository.findOne({
      where: { id: customer.id },
      //relations: { billing: true },
    });

    if (!customerEntity) {
      throw new NotFoundException('Customer not found');
    }

    return customerEntity;
  }

  //? ============================================================================================== */
  //?                                       FindOne                                                  */
  //? ============================================================================================== */

  private async findOne(id: number) {
    const customer = await this.customerRepository.findOne({ where: { id } });
    if (!customer) throw new NotFoundException('Customer not found');
    return customer;
  }

  //? ============================================================================================== */
  //?                                        Update                                                  */
  //? ============================================================================================== */

  async update(customer: Customer, dto: UpdateCustomerDto) {
    const customerEntity = await this.findOne(customer.id);

    try {
      const { billingObject, ...rest } = dto;

      Object.assign(customerEntity, rest);

      if (billingObject) {
        customerEntity.billingObject = billingObject;
      }

      return await this.customerRepository.save(customerEntity);
    } catch (error) {
      handleDBExceptions(error);
    }
  }

  //? ============================================================================================== */
  //?                                 Get_Penalities                                                 */
  //? ============================================================================================== */

  async getPenalities(customer: Customer) {
    const customerEntity = await this.customerRepository.findOne({
      where: { id: customer.id },
      relations: { penalty: true },
    });

    if (!customerEntity) throw new NotFoundException('Customer not found');

    return customerEntity.penalty;
  }

  //? ============================================================================================== */
  //?                              Delete_Penalities                                                 */
  //? ============================================================================================== */

  async deletePenalities(customer: Customer) {
    const customerEntity = await this.customerRepository.findOne({
      where: { id: customer.id },
      relations: { penalty: true },
    });

    if (!customerEntity) throw new NotFoundException('Customer not found');

    if (customerEntity.penalty) {
      customerEntity.penalty.failedCount = 0;
      customerEntity.penalty.blockedUntil = null;
    }

    return await this.customerRepository.save(customerEntity);
  }

  //? ============================================================================================== */
  //?                              FindAll_Passengers                                                */
  //? ============================================================================================== */

  async findAllPassengers(customer: Customer) {
    return this.passengersService.findAllInApp(customer);
  }
}
