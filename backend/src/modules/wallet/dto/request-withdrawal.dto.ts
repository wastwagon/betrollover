import { IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class RequestWithdrawalDto {
  @IsNumber()
  @Min(1, { message: 'Amount must be at least 1' })
  amount: number;

  /** Authenticator or backup code; required only when the user has turned on 2FA. */
  @IsOptional()
  @IsString()
  @MaxLength(32)
  code?: string;
}
