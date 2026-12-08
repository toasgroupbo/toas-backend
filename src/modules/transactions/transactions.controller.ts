// Nest framework
import {
  Get,
  Body,
  Post,
  Param,
  Query,
  UseGuards,
  Controller,
  ParseIntPipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiQuery, ApiTags } from '@nestjs/swagger';

// Tipos (interfaces + enums)
import { TravelStatus } from '../travels/enums';
import { ValidPermissions, ValidResourses } from 'src/common/enums';

// DTOs
import { DiscardTransactionDto } from './dto/discard-transaction.dto';
import { TransactionTravelsPaginationDto } from './dto/transaction-travels-pagination.dto';

// Entidades
import { User } from '../users/entities/user.entity';

// Servicios / helpers
import { Auth, GetCompany, GetUser, Resource } from 'src/auth/decorators';
import { TwoFactorEnabledGuard } from 'src/auth/guards';
import { TransactionsService } from './transactions.service';

//!
@Resource(ValidResourses.TRANSACTION)
@ApiBearerAuth('access-token')
//!
@ApiTags('Transactions')
@Controller('transactions')
export class TransactionsController {
  constructor(private readonly transactionsService: TransactionsService) {}

  //? ============================================================================================== ?/
  //?                              Process_Multiple                                                  ?/
  //? ============================================================================================== ?/

  //!
  @Auth(ValidPermissions.PAY)
  //!
  @Post('process/:travelId')
  async processTransaction(@Param('travelId', ParseIntPipe) travelId: number) {
    return this.transactionsService.processTransaction(travelId);
  }

  //? ============================================================================================== ?/
  //?                              Authorized_Batch                                                  ?/
  //? ============================================================================================== ?/

  //! reintento de la autorización de un lote que quedó PROCESSED (el lote ya existe en el banco).
  //! Mientras exista, process/:travelId responde 409 para no crear un segundo lote
  //!
  @Auth(ValidPermissions.PAY)
  //!
  @Post('authorize/:transactionId')
  async authorizeTransaction(
    @Param('transactionId', ParseIntPipe) transactionId: number,
  ) {
    return await this.transactionsService.authorizeTransaction(transactionId);
  }

  //? ============================================================================================== ?/
  //?                              Get_Batch_Detail                                                  ?/
  //? ============================================================================================== ?/

  //!
  @Auth(ValidPermissions.PAY)
  //!
  @Post('verify/:transactionId')
  async verifyTransaction(
    @Param('transactionId', ParseIntPipe) transactionId: number,
  ) {
    return await this.transactionsService.verifyTransaction(transactionId);
  }

  //? ============================================================================================== ?/
  //?                                    Discard                                                     ?/
  //? ============================================================================================== ?/

  //! descarta a mano un pago que no se va a completar (resultado desconocido, lote sin autorizar o
  //! rechazado) y libera el viaje para pagarlo de nuevo. Antes de llamarlo: revisar Cismart.
  //! 2FA activo + contraseña de quien lo hace, como las demás acciones sensibles
  @UseGuards(TwoFactorEnabledGuard)
  @Auth(ValidPermissions.PAY)
  //!
  @Post(':transactionId/discard')
  async discardTransaction(
    @Param('transactionId', ParseIntPipe) transactionId: number,
    @Body() dto: DiscardTransactionDto,
    @GetUser() user: User,
  ) {
    return await this.transactionsService.discardTransaction(
      transactionId,
      user,
      dto,
    );
  }

  //? ============================================================================================== ?/
  //?                             FindAll_Companies                                                  ?/
  //? ============================================================================================== ?/

  //!
  @Auth(ValidPermissions.READ)
  //!
  @Get('companies')
  findAllCompanies() {
    return this.transactionsService.findAllCompanies();
  }

  //? ============================================================================================== ?/
  //?                               FindAll_Travels                                                  ?/
  //? ============================================================================================== ?/

  //!
  @Auth(ValidPermissions.READ)
  //!
  @ApiQuery({ name: 'companyId', required: false, type: Number }) //! GetCompany
  @ApiQuery({
    name: 'origin_placeId',
    required: false,
    type: Number,
  })
  @ApiQuery({
    name: 'destination_placeId',
    required: false,
    type: Number,
  })
  @ApiQuery({
    name: 'startDate',
    required: false,
    type: String,
  })
  @ApiQuery({
    name: 'endDate',
    required: false,
    type: String,
  })
  @ApiQuery({
    name: 'status',
    required: false,
    enum: TravelStatus,
  })
  @ApiQuery({
    name: 'isPaid',
    required: false,
    type: Boolean,
  })
  @Get('travels')
  findAllForAdmin(
    @Query() pagination: TransactionTravelsPaginationDto,
    @GetCompany() companyId: number,
  ) {
    return this.transactionsService.findAllTravels(pagination, companyId);
  }
}
