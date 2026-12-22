import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum UserRole {
  USER = 'user',
  TIPSTER = 'tipster',
  ADMIN = 'admin',
}

export enum UserStatus {
  ACTIVE = 'active',
  INACTIVE = 'inactive',
  SUSPENDED = 'suspended',
}

@Entity('users')
export class User {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ length: 50, unique: true })
  username: string;

  @Column({ length: 100, unique: true })
  email: string;

  /** Optional; for admin communication when account email is a relay (e.g. Apple Hide My Email). */
  @Column('varchar', { length: 255, nullable: true })
  contactEmail: string | null = null;

  @Column('varchar', { length: 255, select: false, nullable: true })
  password: string | null;

  @Column('varchar', { length: 255, unique: true, nullable: true })
  providerGoogleId: string | null = null;

  @Column('varchar', { length: 255, unique: true, nullable: true })
  providerAppleId: string | null = null;

  @Column({ length: 100 })
  displayName: string;

  @Column('varchar', { length: 255, nullable: true })
  avatar: string | null = null;

  @Column({ type: 'varchar', length: 20, default: 'user' })
  role: UserRole;

  @Column({ type: 'varchar', length: 20, default: 'active' })
  status: UserStatus;

  @Column('varchar', { length: 20, nullable: true })
  phone: string | null = null;

  @Column({ length: 50, default: 'Ghana' })
  country: string;

  @Column({ length: 50, default: 'Africa/Accra' })
  timezone: string;

  @Column({ type: 'timestamp', nullable: true })
  lastLogin: Date | null = null;

  @Column({ length: 3, default: 'GHA' })
  countryCode: string;

  @Column({ length: 10, default: '🇬🇭' })
  flagEmoji: string;

  @Column({ default: false })
  isVerified: boolean;

  @Column({ type: 'timestamp', nullable: true })
  emailVerifiedAt: Date | null = null;

  @Column({ type: 'varchar', length: 64, nullable: true, select: false })
  emailVerificationToken: string | null = null;

  @Column({ default: true })
  emailNotifications: boolean;

  @Column({ default: false })
  pushNotifications: boolean;

  @Column({ default: false })
  marketingConsent: boolean;

  @Column({ type: 'timestamp', nullable: true })
  marketingConsentAt: Date | null = null;

  @Column('text', { nullable: true })
  bio: string | null = null;

  @Column('date', { nullable: true })
  dateOfBirth: Date | null = null;

  @Column('timestamp', { nullable: true })
  ageVerifiedAt: Date | null = null;

  @Column({ type: 'bigint', unique: true, nullable: true })
  telegramUserId: string | null = null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  telegramUsername: string | null = null;

  @Column({ type: 'varchar', length: 255, nullable: true, select: false })
  twoFactorSecret: string | null = null;

  @Column({ type: 'timestamp', nullable: true })
  twoFactorEnabledAt: Date | null = null;

  @Column({ type: 'text', nullable: true, select: false })
  twoFactorBackupCodes: string | null = null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
