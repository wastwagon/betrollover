import { IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class RequestWithdrawalDto {
  @IsNumber()
  @Min(1, { message: 'Amount must be at least 1' })
  amount: number;

  /** Authenticator/backup code when 2FA is on, otherwise the code from POST /wallet/withdraw/code. */
  @IsOptional()
  @IsString()
  @MaxLength(32)
  code?: string;
}
