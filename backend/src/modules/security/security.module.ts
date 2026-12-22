import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../users/entities/user.entity';
import { EmailModule } from '../email/email.module';
import { SecurityActionCode } from './entities/security-action-code.entity';
import { TwoFactorService } from './two-factor.service';

@Module({
  imports: [TypeOrmModule.forFeature([User, SecurityActionCode]), forwardRef(() => EmailModule)],
  providers: [TwoFactorService],
  exports: [TwoFactorService],
})
export class SecurityModule {}
