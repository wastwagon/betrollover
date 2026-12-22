import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { TwoFactorService } from '../security/two-factor.service';
import { ResponsibleGamblingService } from '../responsible-gambling/responsible-gambling.service';
import { ForbiddenException } from '@nestjs/common';
import { WalletService } from './wallet.service';
import { PaystackService } from './paystack.service';
import { UsersService } from '../users/users.service';
import { NotificationsService } from '../notifications/notifications.service';
import { EmailService } from '../email/email.service';
import { UserWallet } from './entities/user-wallet.entity';
import { WalletTransaction } from './entities/wallet-transaction.entity';
import { DepositRequest } from './entities/deposit-request.entity';
import { PayoutMethod } from './entities/payout-method.entity';
import { WithdrawalRequest } from './entities/withdrawal-request.entity';

describe('WalletService', () => {
  let service: WalletService;
  let depositRepo: jest.Mocked<{ findOne: jest.Mock; update: jest.Mock }>;
  let withdrawalRepo: jest.Mocked<{ find: jest.Mock; save: jest.Mock; findOne: jest.Mock; update: jest.Mock }>;
  let txRepo: jest.Mocked<{ save: jest.Mock; findOne: jest.Mock }>;
  let paystackService: jest.Mocked<Partial<PaystackService>>;
  let creditSpy: jest.SpyInstance;
  let walletRepo: jest.Mocked<{ findOne: jest.Mock; create: jest.Mock; save: jest.Mock; manager: { transaction: jest.Mock } }>;

  const mockDeposit = {
    id: 1,
    userId: 10,
    reference: 'dep_ref_123',
    amount: 50,
    currency: 'GHS',
    status: 'pending',
    paystackReference: null,
  };

  beforeEach(async () => {
    walletRepo = {
      findOne: jest.fn().mockResolvedValue({ userId: 10, balance: 0, currency: 'GHS', status: 'active' }),
      create: jest.fn((input) => input),
      save: jest.fn(async (input) => input),
      manager: { transaction: jest.fn() },
    };
    depositRepo = {
      findOne: jest.fn(),
      update: jest.fn(),
    };
    withdrawalRepo = {
      find: jest.fn(),
      save: jest.fn(async (input) => input),
      findOne: jest.fn(),
      update: jest.fn(),
    };
    txRepo = {
      save: jest.fn(),
      findOne: jest.fn().mockResolvedValue(null),
    };
    paystackService = {
      verifyWebhookSignature: jest.fn(),
      verifyTransaction: jest.fn(),
      verifyTransfer: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WalletService,
        { provide: getRepositoryToken(UserWallet), useValue: walletRepo },
        { provide: getRepositoryToken(WalletTransaction), useValue: txRepo },
        { provide: getRepositoryToken(DepositRequest), useValue: depositRepo },
        { provide: getRepositoryToken(PayoutMethod), useValue: { find: jest.fn() } },
        { provide: getRepositoryToken(WithdrawalRequest), useValue: withdrawalRepo },
        { provide: PaystackService, useValue: paystackService },
        { provide: UsersService, useValue: { findById: jest.fn().mockResolvedValue({ displayName: 'Test', email: 'test@example.com' }) } },
        { provide: NotificationsService, useValue: { create: jest.fn().mockResolvedValue({}) } },
        { provide: EmailService, useValue: { sendAdminNotification: jest.fn().mockResolvedValue({}) } },
        { provide: ConfigService, useValue: { get: jest.fn() } },
        { provide: TwoFactorService, useValue: { confirmWithdrawal: jest.fn().mockResolvedValue(undefined) } },
        { provide: ResponsibleGamblingService, useValue: { assertCanSpend: jest.fn().mockResolvedValue(undefined) } },
      ],
    }).compile();

    service = module.get<WalletService>(WalletService);
    creditSpy = jest.spyOn(service, 'credit').mockResolvedValue(undefined);
    jest.clearAllMocks();
  });

  describe('handlePaystackWebhook', () => {
    const validPayload = {
      event: 'charge.success',
      data: { reference: 'dep_ref_123', id: 'paystack_tx_1' },
    };
    const rawBody = JSON.stringify(validPayload);

    it('should return received: false when signature is invalid', async () => {
      (paystackService.verifyWebhookSignature as jest.Mock).mockResolvedValue(false);

      const result = await service.handlePaystackWebhook(rawBody, 'bad-signature');

      expect(result).toEqual({ received: false, reason: 'Invalid signature' });
      expect(depositRepo.update).not.toHaveBeenCalled();
      expect(creditSpy).not.toHaveBeenCalled();
    });

    it('should return received: true without crediting when event is not charge.success', async () => {
      (paystackService.verifyWebhookSignature as jest.Mock).mockResolvedValue(true);

      const payload = { event: 'subscription.create', data: {} };
      const result = await service.handlePaystackWebhook(JSON.stringify(payload), 'valid-sig');

      expect(result).toEqual({ received: true });
      expect(depositRepo.update).not.toHaveBeenCalled();
      expect(creditSpy).not.toHaveBeenCalled();
    });

    it('should return received: true without crediting when Paystack verify fails', async () => {
      (paystackService.verifyWebhookSignature as jest.Mock).mockResolvedValue(true);
      (paystackService.verifyTransaction as jest.Mock).mockResolvedValue(null);

      const result = await service.handlePaystackWebhook(rawBody, 'valid-sig');

      expect(result).toEqual({ received: true });
      expect(depositRepo.update).not.toHaveBeenCalled();
      expect(creditSpy).not.toHaveBeenCalled();
    });

    it('should return received: true without crediting when deposit already processed (idempotency)', async () => {
      (paystackService.verifyWebhookSignature as jest.Mock).mockResolvedValue(true);
      (paystackService.verifyTransaction as jest.Mock).mockResolvedValue({ status: 'success', amount: 5000 });
      (depositRepo.update as jest.Mock).mockResolvedValue({ affected: 0 }); // Already completed

      const result = await service.handlePaystackWebhook(rawBody, 'valid-sig');

      expect(result).toEqual({ received: true });
      expect(depositRepo.update).toHaveBeenCalledWith(
        { reference: 'dep_ref_123', status: 'pending' },
        { status: 'completed', paystackReference: 'paystack_tx_1' },
      );
      expect(creditSpy).not.toHaveBeenCalled();
    });

    it('should credit wallet when deposit is successfully claimed', async () => {
      (paystackService.verifyWebhookSignature as jest.Mock).mockResolvedValue(true);
      (paystackService.verifyTransaction as jest.Mock).mockResolvedValue({ status: 'success', amount: 5000 });
      (depositRepo.update as jest.Mock).mockResolvedValue({ affected: 1 });
      (depositRepo.findOne as jest.Mock).mockResolvedValue(mockDeposit);

      const result = await service.handlePaystackWebhook(rawBody, 'valid-sig');

      expect(result).toEqual({ received: true });
      expect(creditSpy).toHaveBeenCalledWith(
        10,
        50,
        'deposit',
        'dep_ref_123',
        'Wallet deposit via Paystack',
      );
    });

    it('should reject webhook credit when wallet is frozen', async () => {
      walletRepo.findOne.mockResolvedValue({ userId: 10, balance: 0, currency: 'GHS', status: 'frozen' });
      (paystackService.verifyWebhookSignature as jest.Mock).mockResolvedValue(true);
      (paystackService.verifyTransaction as jest.Mock).mockResolvedValue({ status: 'success', amount: 5000 });
      (depositRepo.update as jest.Mock).mockResolvedValue({ affected: 1 });
      (depositRepo.findOne as jest.Mock).mockResolvedValue(mockDeposit);

      await expect(service.handlePaystackWebhook(rawBody, 'valid-sig')).rejects.toThrow(ForbiddenException);
      expect(creditSpy).not.toHaveBeenCalled();
    });

    it('should complete a processing withdrawal on transfer.success', async () => {
      (paystackService.verifyWebhookSignature as jest.Mock).mockResolvedValue(true);
      (paystackService.verifyTransfer as jest.Mock).mockResolvedValue({ status: 'success' });
      (withdrawalRepo.update as jest.Mock).mockResolvedValue({ affected: 1 });
      (withdrawalRepo.findOne as jest.Mock).mockResolvedValue({
        id: 9,
        userId: 10,
        amount: 25,
        currency: 'GHS',
        reference: 'wdr_ref_1',
        status: 'completed',
      });

      const payload = {
        event: 'transfer.success',
        data: { reference: 'wdr_ref_1', transfer_code: 'TRF_abc' },
      };
      const result = await service.handlePaystackWebhook(JSON.stringify(payload), 'valid-sig');

      expect(result).toEqual({ received: true });
      expect(withdrawalRepo.update).toHaveBeenCalled();
      expect(creditSpy).not.toHaveBeenCalled();
    });

    it('should refund the wallet on transfer.failed', async () => {
      (paystackService.verifyWebhookSignature as jest.Mock).mockResolvedValue(true);
      (withdrawalRepo.update as jest.Mock).mockResolvedValue({ affected: 1 });
      (withdrawalRepo.findOne as jest.Mock).mockResolvedValue({
        id: 9,
        userId: 10,
        amount: 25,
        currency: 'GHS',
        reference: 'wdr_ref_1',
        status: 'failed',
      });

      const payload = {
        event: 'transfer.failed',
        data: { reference: 'wdr_ref_1', transfer_code: 'TRF_abc', reason: 'Insufficient balance' },
      };
      const result = await service.handlePaystackWebhook(JSON.stringify(payload), 'valid-sig');

      expect(result).toEqual({ received: true });
      expect(creditSpy).toHaveBeenCalledWith(10, 25, 'refund', 'wdr_ref_1', 'Withdrawal failed - refund');
    });

    it('should not refund twice when transfer.failed is already finalized', async () => {
      (paystackService.verifyWebhookSignature as jest.Mock).mockResolvedValue(true);
      (withdrawalRepo.update as jest.Mock).mockResolvedValue({ affected: 0 });

      const payload = {
        event: 'transfer.failed',
        data: { reference: 'wdr_ref_1', transfer_code: 'TRF_abc' },
      };
      const result = await service.handlePaystackWebhook(JSON.stringify(payload), 'valid-sig');

      expect(result).toEqual({ received: true });
      expect(creditSpy).not.toHaveBeenCalled();
    });
  });
});
