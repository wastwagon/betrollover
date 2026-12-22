import { Test, TestingModule } from '@nestjs/testing';
import { UnauthorizedException, BadRequestException, ConflictException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service';
import { UsersService } from '../users/users.service';
import { WalletService } from '../wallet/wallet.service';
import { EmailService } from '../email/email.service';
import { ReferralsService } from '../referrals/referrals.service';
import { Tipster } from '../predictions/entities/tipster.entity';
import { PasswordResetOtp } from '../otp/entities/password-reset-otp.entity';
import { RefreshToken } from './entities/refresh-token.entity';
import { User, UserRole } from '../users/entities/user.entity';
import { TwoFactorService } from '../security/two-factor.service';

describe('AuthService', () => {
  let service: AuthService;
  let moduleRef: TestingModule;
  let usersService: jest.Mocked<Partial<UsersService>>;
  let jwtService: jest.Mocked<Partial<JwtService>>;
  let walletService: jest.Mocked<Partial<WalletService>>;
  let emailService: jest.Mocked<Partial<EmailService>>;
  let referralsService: { registerSignup: jest.Mock };
  let twoFactorService: { isEnabled: jest.Mock; verifyUserCode: jest.Mock };

  const mockUser: Partial<User> = {
    id: 1,
    email: 'test@example.com',
    username: 'testuser',
    displayName: 'Test User',
    role: UserRole.USER,
    avatar: null,
    bio: null,
  };

  beforeEach(async () => {
    usersService = {
      findByEmail: jest.fn(),
      findById: jest.fn(),
      validatePassword: jest.fn(),
      create: jest.fn(),
      allocateUniqueUsername: jest.fn(),
      setEmailVerified: jest.fn(),
      isAtLeast18: jest.fn().mockReturnValue(true),
      verifyEmailByToken: jest.fn(),
      getEmailVerificationStatus: jest.fn(),
      setEmailVerificationToken: jest.fn(),
    };
    jwtService = {
      sign: jest.fn().mockReturnValue('mock-jwt-token'),
    };
    walletService = {
      getOrCreateWallet: jest.fn().mockResolvedValue({}),
    };
    emailService = {
      sendAdminNotification: jest.fn().mockResolvedValue(undefined),
      sendVerificationEmail: jest.fn().mockResolvedValue({ sent: true }),
    };

    referralsService = { registerSignup: jest.fn().mockResolvedValue(undefined) };
    twoFactorService = { isEnabled: jest.fn().mockResolvedValue(false), verifyUserCode: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UsersService, useValue: usersService },
        { provide: JwtService, useValue: jwtService },
        { provide: WalletService, useValue: walletService },
        { provide: EmailService, useValue: emailService },
        { provide: ReferralsService, useValue: referralsService },
        { provide: TwoFactorService, useValue: twoFactorService },
        { provide: ConfigService, useValue: { get: jest.fn().mockReturnValue('http://localhost:6002') } },
        { provide: getRepositoryToken(Tipster), useValue: { findOne: jest.fn(), create: jest.fn(), save: jest.fn() } },
        { provide: getRepositoryToken(PasswordResetOtp), useValue: { findOne: jest.fn(), save: jest.fn(), delete: jest.fn() } },
        { provide: getRepositoryToken(RefreshToken), useValue: { findOne: jest.fn(), save: jest.fn(), delete: jest.fn(), create: jest.fn((o) => o) } },
      ],
    }).compile();

    moduleRef = module;
    service = module.get<AuthService>(AuthService);
    jest.clearAllMocks();
  });

  describe('validateUser', () => {
    it('should return user when email and password are valid', async () => {
      (usersService.findByEmail as jest.Mock).mockResolvedValue(mockUser);
      (usersService.validatePassword as jest.Mock).mockResolvedValue(true);

      const result = await service.validateUser('test@example.com', 'password123');

      expect(result).toEqual(mockUser);
      expect(usersService.findByEmail).toHaveBeenCalledWith('test@example.com');
      expect(usersService.validatePassword).toHaveBeenCalledWith(mockUser, 'password123');
    });

    it('should return null when user not found', async () => {
      (usersService.findByEmail as jest.Mock).mockResolvedValue(null);

      const result = await service.validateUser('unknown@example.com', 'password123');

      expect(result).toBeNull();
      expect(usersService.validatePassword).not.toHaveBeenCalled();
    });

    it('should return null when password is invalid', async () => {
      (usersService.findByEmail as jest.Mock).mockResolvedValue(mockUser);
      (usersService.validatePassword as jest.Mock).mockResolvedValue(false);

      const result = await service.validateUser('test@example.com', 'wrongpassword');

      expect(result).toBeNull();
    });
  });

  describe('createTokenForUser', () => {
    it('should return a JWT token', () => {
      const token = service.createTokenForUser({ id: 1, email: 'test@example.com' });

      expect(token).toBe('mock-jwt-token');
      expect(jwtService.sign).toHaveBeenCalledWith({ sub: 1, email: 'test@example.com' });
    });
  });

  describe('login', () => {
    it('should return access_token, refresh_token and user', async () => {
      (usersService.findById as jest.Mock).mockResolvedValue({ ...mockUser, emailVerifiedAt: new Date() });

      const result = await service.login(mockUser as User);

      expect(result).toHaveProperty('access_token', 'mock-jwt-token');
      expect(result).toHaveProperty('refresh_token');
      expect(typeof result.refresh_token).toBe('string');
      expect(result.refresh_token.length).toBeGreaterThan(0);
      expect(result).toHaveProperty('user');
      expect(result.user).toMatchObject({
        id: 1,
        email: 'test@example.com',
        username: 'testuser',
        displayName: 'Test User',
        role: UserRole.USER,
      });
    });
  });

  describe('two-factor sign-in', () => {
    it('returns tokens directly when 2FA is off', async () => {
      twoFactorService.isEnabled.mockResolvedValue(false);
      (usersService.findById as jest.Mock).mockResolvedValue(mockUser);
      const result = await service.startSession(mockUser as User);
      expect(result).toHaveProperty('access_token', 'mock-jwt-token');
    });

    it('returns a short-lived challenge instead of tokens when 2FA is on', async () => {
      twoFactorService.isEnabled.mockResolvedValue(true);
      const result = await service.startSession(mockUser as User);
      expect(result).toEqual({ two_factor_required: true, challenge_token: 'mock-jwt-token' });
      expect(jwtService.sign).toHaveBeenCalledWith(
        { sub: 1, email: 'test@example.com', purpose: '2fa' },
        { expiresIn: '5m' },
      );
    });

    it('rejects a wrong code and accepts a valid one', async () => {
      (jwtService as { verify?: jest.Mock }).verify = jest.fn().mockReturnValue({ sub: 1, email: 'test@example.com', purpose: '2fa' });
      (usersService.findById as jest.Mock).mockResolvedValue(mockUser);
      (usersService as { updateLastLogin?: jest.Mock }).updateLastLogin = jest.fn();

      twoFactorService.verifyUserCode.mockResolvedValue(false);
      await expect(service.completeTwoFactorLogin('challenge', '000000')).rejects.toThrow(UnauthorizedException);

      twoFactorService.verifyUserCode.mockResolvedValue(true);
      const result = await service.completeTwoFactorLogin('challenge', '123456');
      expect(result).toHaveProperty('access_token', 'mock-jwt-token');
    });

    it('rejects ordinary access tokens used as a challenge', async () => {
      (jwtService as { verify?: jest.Mock }).verify = jest.fn().mockReturnValue({ sub: 1, email: 'test@example.com' });
      await expect(service.completeTwoFactorLogin('access-token', '123456')).rejects.toThrow(UnauthorizedException);
      expect(twoFactorService.verifyUserCode).not.toHaveBeenCalled();
    });
  });

  describe('verifyEmail', () => {
    it('should return verified: false when token is empty', async () => {
      const result = await service.verifyEmail('');

      expect(result).toEqual({ verified: false, message: expect.stringContaining('invalid') });
      expect(usersService.verifyEmailByToken).not.toHaveBeenCalled();
    });

    it('should return verified: true when token is valid', async () => {
      (usersService.verifyEmailByToken as jest.Mock).mockResolvedValue(mockUser);

      const result = await service.verifyEmail('valid-token');

      expect(result).toEqual({ verified: true, message: 'Email verified successfully. You can now sign in.' });
    });

    it('should return verified: false when token is invalid', async () => {
      (usersService.verifyEmailByToken as jest.Mock).mockResolvedValue(null);

      const result = await service.verifyEmail('invalid-token');

      expect(result.verified).toBe(false);
    });
  });

  describe('refresh', () => {
    it('should throw when refresh_token is empty', async () => {
      await expect(service.refresh('')).rejects.toThrow(UnauthorizedException);
      await expect(service.refresh('')).rejects.toThrow('Refresh token is required');
    });

    it('should throw when refresh token is invalid', async () => {
      const refreshTokenRepo = moduleRef.get(getRepositoryToken(RefreshToken)) as { findOne: jest.Mock };
      (refreshTokenRepo.findOne as jest.Mock).mockResolvedValue(null);

      await expect(service.refresh('invalid-token')).rejects.toThrow(UnauthorizedException);
      await expect(service.refresh('invalid-token')).rejects.toThrow('Invalid or expired');
    });
  });

  describe('logout', () => {
    it('should return revoked: false when token is empty', async () => {
      const result = await service.logout('');
      expect(result).toEqual({ revoked: false });
    });
  });

  describe('register', () => {
    it('rejects a weak password', async () => {
      await expect(
        service.register({ email: 'new@example.com', password: 'short' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(usersService.create).not.toHaveBeenCalled();
    });

    it('rejects an email that already exists', async () => {
      (usersService.findByEmail as jest.Mock).mockResolvedValue(mockUser);
      await expect(
        service.register({ email: 'test@example.com', password: 'Password1' }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(usersService.create).not.toHaveBeenCalled();
    });

    it('creates the user, wallet, and session without sending a verification email', async () => {
      (usersService.findByEmail as jest.Mock).mockResolvedValue(null);
      (usersService.allocateUniqueUsername as jest.Mock).mockResolvedValue('newuser');
      (usersService.create as jest.Mock).mockResolvedValue({ ...mockUser, id: 9, email: 'new@example.com', username: 'newuser' });
      (usersService.findById as jest.Mock).mockResolvedValue({ ...mockUser, id: 9, emailVerifiedAt: new Date() });
      const tipsterRepo = moduleRef.get(getRepositoryToken(Tipster)) as { findOne: jest.Mock; create: jest.Mock; save: jest.Mock };
      tipsterRepo.findOne.mockResolvedValue(null);
      tipsterRepo.create.mockImplementation((o) => o);
      tipsterRepo.save.mockResolvedValue({});

      const result = await service.register({
        email: 'New@example.com',
        password: 'Password1',
        referralCode: 'ABCD1234',
      });

      expect(usersService.create).toHaveBeenCalledWith(
        expect.objectContaining({ email: 'new@example.com', username: 'newuser', password: 'Password1' }),
      );
      expect(walletService.getOrCreateWallet).toHaveBeenCalledWith(9);
      expect(referralsService.registerSignup).toHaveBeenCalledWith(9, 'ABCD1234');
      expect(emailService.sendVerificationEmail).not.toHaveBeenCalled();
      expect(result.access_token).toBe('mock-jwt-token');
    });
  });

});
