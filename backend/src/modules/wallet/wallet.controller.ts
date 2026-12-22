import { Body, Controller, Get, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { User } from '../users/entities/user.entity';
import { WalletService } from './wallet.service';
import { PaystackService } from './paystack.service';
import { InitializeDepositDto } from './dto/initialize-deposit.dto';
import { AddPayoutMethodDto } from './dto/add-payout-method.dto';
import { RequestWithdrawalDto } from './dto/request-withdrawal.dto';
import { TwoFactorService } from '../security/two-factor.service';

/** Paystack webhook request with raw body preserved for signature verification */
interface PaystackWebhookRequest {
  rawBody?: string;
  body?: unknown;
  headers: { [key: string]: string | string[] | undefined };
}

@Controller('wallet')
@Throttle({ default: { limit: 80, ttl: 60000 } })
export class WalletController {
  constructor(
    private readonly walletService: WalletService,
    private readonly paystackService: PaystackService,
    private readonly twoFactorService: TwoFactorService,
  ) {}

  @Get('balance')
  @UseGuards(JwtAuthGuard)
  async getBalance(@CurrentUser() user: { id: number }) {
    return this.walletService.getBalance(user.id);
  }

  @Get('transactions')
  @UseGuards(JwtAuthGuard)
  async getTransactions(@CurrentUser() user: { id: number }) {
    return this.walletService.getTransactions(user.id);
  }

  @Get('deposit/verify')
  @UseGuards(JwtAuthGuard)
  async verifyDeposit(@CurrentUser() user: { id: number }, @Query('ref') ref: string) {
    if (!ref) return { credited: false };
    return this.walletService.verifyDepositByRef(user.id, ref);
  }

  @Post('deposit/initialize')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 8, ttl: 60000 } })
  async initializeDeposit(
    @CurrentUser() user: User,
    @Body() dto: InitializeDepositDto,
  ) {
    return this.walletService.initializeDeposit(user, dto.amount);
  }

  @Get('payout-methods')
  @UseGuards(JwtAuthGuard)
  async getPayoutMethods(@CurrentUser() user: { id: number }) {
    return this.walletService.getPayoutMethods(user.id);
  }

  @Post('payout-methods')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async addPayoutMethod(
    @CurrentUser() user: User,
    @Body() dto: AddPayoutMethodDto,
  ) {
    return this.walletService.addPayoutMethod(user, dto);
  }

  @Post('withdraw/code')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 5, ttl: 600000 } })
  async requestWithdrawalCode(@CurrentUser() user: User) {
    return this.twoFactorService.requestActionCode(user, 'withdrawal');
  }

  @Post('withdraw')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 6, ttl: 60000 } })
  async requestWithdrawal(
    @CurrentUser() user: User,
    @Body() dto: RequestWithdrawalDto,
  ) {
    return this.walletService.requestWithdrawal(user, dto.amount, dto.code);
  }

  @Get('withdrawals')
  @UseGuards(JwtAuthGuard)
  async getWithdrawals(@CurrentUser() user: { id: number }) {
    return this.walletService.getWithdrawals(user.id);
  }

  @Post('paystack-webhook')
  @Throttle({ default: { limit: 300, ttl: 60000 } })
  async paystackWebhook(@Req() req: PaystackWebhookRequest) {
    const rawBody = req.rawBody || JSON.stringify(req.body || '');
    const signature = (req.headers['x-paystack-signature'] as string) || '';
    return this.walletService.handlePaystackWebhook(rawBody, signature);
  }
}
