import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

const money = { type: 'numeric' as const, precision: 12, scale: 2, nullable: true, transformer: { to: (v: number | null) => v, from: (v: string | null) => (v == null ? null : Number(v)) } };

@Entity('responsible_gambling_settings')
export class ResponsibleGamblingSettings {
  @PrimaryColumn({ type: 'int' })
  userId: number;

  @Column(money)
  dailyLimit: number | null = null;

  @Column(money)
  weeklyLimit: number | null = null;

  @Column(money)
  monthlyLimit: number | null = null;

  @Column(money)
  pendingDailyLimit: number | null = null;

  @Column(money)
  pendingWeeklyLimit: number | null = null;

  @Column(money)
  pendingMonthlyLimit: number | null = null;

  @Column({ type: 'timestamp', nullable: true })
  pendingEffectiveAt: Date | null = null;

  @Column({ type: 'timestamp', nullable: true })
  selfExcludedUntil: Date | null = null;

  @UpdateDateColumn()
  updatedAt: Date;
}
