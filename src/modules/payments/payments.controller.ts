// Nest framework
import { Body, Post, Logger, UseGuards, Controller } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

// Librerías externas
import { randomUUID } from 'crypto';

// Tipos (interfaces + enums)
import { ValidPermissions, ValidResourses } from 'src/common/enums';
import { QrCallbackResponse } from './interfaces/qr-callback-response.interface';

// DTOs
import { GenerateQrDto } from './dto/generate-qr.dto';
import { GenerateWalletForRechargeDto } from './dto/recharge-qr.dto';
import { VerifyQrDto, VerifyQrRechargeDto } from './dto/verify-qr.dto';

// Servicios / helpers
import {
  Auth,
  Resource,
  GetPrincipal,
  type Principal,
} from 'src/auth/decorators';
import { BasicAuthGuard } from './guards/basic-auth.guard';
import { PaymentsService } from './payments.service';

//!
@Resource(ValidResourses.PAYMENTS)
@ApiBearerAuth('access-token')
//!

@ApiTags('Payments')
@Controller('payments')
export class PaymentsController {
  private readonly logger = new Logger(PaymentsController.name);

  constructor(private readonly paymentsService: PaymentsService) {}

  //? ============================================================================================== */
  //?                                   Generate_QR                                                  */
  //? ============================================================================================== */

  //! lo usan la app (tickets propios) y el cajero (tickets de oficina de su empresa)
  //!
  @Auth()
  //!
  @Post('generate')
  generateQr(@Body() dto: GenerateQrDto, @GetPrincipal() principal: Principal) {
    return this.paymentsService.generateQr(dto, principal);
  }

  //? ============================================================================================== */
  //?                                      Recharge                                                  */
  //? ============================================================================================== */

  //!
  @Auth(ValidPermissions.RECHARGE)
  //!
  @Post('recharge/qr')
  createRechargeQr(@Body() dto: GenerateWalletForRechargeDto) {
    return this.paymentsService.generateQrForRecharge(dto);
  }

  //? ============================================================================================== */
  //?                                    Verify_QR                                                   */
  //? ============================================================================================== */

  //!
  @Auth()
  //!
  @Post('verify-qr')
  verifyQr(@Body() dto: VerifyQrDto, @GetPrincipal() principal: Principal) {
    return this.paymentsService.verifyQr(dto.ticketId, principal);
  }

  //!
  @Auth(ValidPermissions.RECHARGE)
  //!
  @Post('verify-qr-recharge')
  verifyRechargeQr(@Body() dto: VerifyQrRechargeDto) {
    return this.paymentsService.verifyRechargeQr(dto.IdCorrelation);
  }

  //? ============================================================================================== */
  //?                                      CallBack                                                  */
  //? ============================================================================================== */

  //! lo llama el BCP (Basic Auth, sin JWT). Siempre responde 200 con el State que espera el banco:
  //! '000' = procesado, '999' = error (el banco puede reintentar)
  @Post('qr/callback')
  @UseGuards(BasicAuthGuard)
  async receiveQrCallback(@Body() response: QrCallbackResponse) {
    try {
      await this.paymentsService.callback(response);

      return {
        State: '000',
        Mensaje: 'COMPLETADO',
        Data: {
          id: response.Id,
        },
      };
    } catch (error) {
      this.logger.error(
        `QR callback failed for CorrelationId ${response?.CorrelationId}`,
        error instanceof Error ? error.stack : String(error),
      );

      return {
        State: '999',
        Mensaje: 'ERROR',
        Data: {
          id: `E-${randomUUID()}`,
        },
      };
    }
  }
}
