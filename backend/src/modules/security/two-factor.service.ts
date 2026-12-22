import { BadRequestException, ForbiddenException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as crypto from 'crypto';
import { User } from '../users/entities/user.entity';
import { generateTotpSecret, totpAuthUrl, verifyTotp } from '../../common/totp.util';

const ISSUER = 'BetRollover';
const BACKUP_CODE_COUNT = 8;

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function normalizeBackupCode(code: string): string {
  return code.toLowerCase().replace(/[^a-z0-9]/g, '');
}

@Injectable()
export class TwoFactorService {
  private readonly logger = new Logger(TwoFactorService.name);

  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
  ) {}

  /** Separate key so rotating JWT_SECRET does not lock users out of 2FA. */
  private encryptionKey(): Buffer {
    const raw = process.env.TWO_FACTOR_ENCRYPTION_KEY || process.env.JWT_SECRET || 'dev-secret-change-me';
    return crypto.createHash('sha256').update(raw).digest();
  }

  private encrypt(plain: string): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.encryptionKey(), iv);
    const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), enc.toString('base64')].join(':');
  }

  private decrypt(payload: string): string {
    const [version, iv, tag, data] = payload.split(':');
    if (version !== 'v1' || !iv || !tag || !data) throw new Error('Unsupported 2FA secret format');
    const decipher = crypto.createDecipheriv('aes-256-gcm', this.encryptionKey(), Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
  }

  private async loadSecrets(userId: number) {
    return this.userRepo.findOne({
      where: { id: userId },
      select: ['id', 'email', 'twoFactorSecret', 'twoFactorEnabledAt', 'twoFactorBackupCodes'],
    });
  }

  async isEnabled(userId: number): Promise<boolean> {
    const user = await this.userRepo.findOne({ where: { id: userId }, select: ['id', 'twoFactorEnabledAt'] });
    return !!user?.twoFactorEnabledAt;
  }

  async status(userId: number) {
    const user = await this.loadSecrets(userId);
    const remaining = user?.twoFactorBackupCodes ? (JSON.parse(user.twoFactorBackupCodes) as string[]).length : 0;
    return { enabled: !!user?.twoFactorEnabledAt, enabledAt: user?.twoFactorEnabledAt ?? null, backupCodesRemaining: remaining };
  }

  /** Start setup: stores a fresh (inactive) secret and returns it for the authenticator app. */
  async setup(userId: number) {
    const user = await this.loadSecrets(userId);
    if (!user) throw new UnauthorizedException();
    if (user.twoFactorEnabledAt) throw new BadRequestException('Two-factor authentication is already on.');
    const secret = generateTotpSecret();
    await this.userRepo.update(userId, { twoFactorSecret: this.encrypt(secret) });
    return { secret, otpauthUrl: totpAuthUrl(secret, user.email, ISSUER) };
  }

  /** Confirm setup with a code from the app; returns one-time backup codes (shown once). */
  async enable(userId: number, code: string) {
    const user = await this.loadSecrets(userId);
    if (!user?.twoFactorSecret) throw new BadRequestException('Start setup first.');
    if (user.twoFactorEnabledAt) throw new BadRequestException('Two-factor authentication is already on.');
    if (!verifyTotp(this.decrypt(user.twoFactorSecret), code || '')) {
      throw new BadRequestException('That code is not valid. Check the time on your phone and try again.');
    }
    const backupCodes = Array.from({ length: BACKUP_CODE_COUNT }, () => {
      const raw = crypto.randomBytes(5).toString('hex');
      return `${raw.slice(0, 5)}-${raw.slice(5)}`;
    });
    await this.userRepo.update(userId, {
      twoFactorEnabledAt: new Date(),
      twoFactorBackupCodes: JSON.stringify(backupCodes.map((c) => sha256(normalizeBackupCode(c)))),
    });
    return { enabled: true, backupCodes };
  }

  async disable(userId: number, code: string) {
    if (!(await this.verifyUserCode(userId, code))) {
      throw new BadRequestException('That code is not valid.');
    }
    await this.userRepo.update(userId, { twoFactorSecret: null, twoFactorEnabledAt: null, twoFactorBackupCodes: null });
    return { enabled: false };
  }

  /** Authenticator code or an unused backup code (which is then consumed). */
  async verifyUserCode(userId: number, code: string): Promise<boolean> {
    const user = await this.loadSecrets(userId);
    if (!user?.twoFactorEnabledAt || !user.twoFactorSecret) return false;
    const submitted = (code || '').trim();
    if (/^\d{6}$/.test(submitted.replace(/\s/g, ''))) {
      try {
        return verifyTotp(this.decrypt(user.twoFactorSecret), submitted);
      } catch (err) {
        this.logger.error(`2FA secret for user ${userId} could not be decrypted: ${err instanceof Error ? err.message : err}`);
        return false;
      }
    }
    const hashes = user.twoFactorBackupCodes ? (JSON.parse(user.twoFactorBackupCodes) as string[]) : [];
    const hash = sha256(normalizeBackupCode(submitted));
    const idx = hashes.indexOf(hash);
    if (idx === -1) return false;
    hashes.splice(idx, 1);
    await this.userRepo.update(userId, { twoFactorBackupCodes: JSON.stringify(hashes) });
    return true;
  }

  /** Withdrawals only need a code for users who turned 2FA on themselves; everyone else is unaffected. */
  async confirmWithdrawal(userId: number, code: string | undefined): Promise<void> {
    if (!(await this.isEnabled(userId))) return;
    if (!(code || '').trim()) {
      throw new ForbiddenException('Enter the code from your authenticator app to confirm this withdrawal.');
    }
    if (!(await this.verifyUserCode(userId, code as string))) throw new ForbiddenException('That code is not valid.');
  }
}
