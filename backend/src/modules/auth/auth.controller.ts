import { Body, Controller, Get, HttpException, Logger, Post, Query, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { GoogleLoginDto } from './dto/google-login.dto';
import { AppleLoginDto } from './dto/apple-login.dto';
import { LocalAuthGuard } from './guards/local-auth.guard';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { CurrentUser } from './decorators/current-user.decorator';
import { User } from '../users/entities/user.entity';
import { TwoFactorService } from '../security/two-factor.service';

@Controller('auth')
@UseGuards(ThrottlerGuard)
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(
    private readonly authService: AuthService,
    private readonly twoFactorService: TwoFactorService,
  ) { }

  @Post('register')
  @Throttle({ default: { limit: 8, ttl: 3600000 } }) // 8 per hour per IP
  async register(@Body() dto: RegisterDto) {
    try {
      return await this.authService.register({
        email: dto.email,
        password: dto.password,
        referralCode: dto.referralCode,
      });
    } catch (err: unknown) {
      if (err instanceof HttpException) throw err;
      const e = err as { message?: string; stack?: string };
      this.logger.error(`[Register] ${e?.message ?? err}`, e?.stack);
      throw err;
    }
  }

  @Post('google')
  @Throttle({ default: { limit: 10, ttl: 60000 } }) // 10 per min per IP
  async googleLogin(@Body() dto: GoogleLoginDto) {
    return this.authService.googleLogin(dto.id_token);
  }

  @Post('apple')
  @Throttle({ default: { limit: 10, ttl: 60000 } }) // 10 per min per IP
  async appleLogin(@Body() dto: AppleLoginDto) {
    return this.authService.appleLogin(dto.id_token, dto.user, dto.nonce);
  }

  @Post('login')
  @Throttle({ default: { limit: 5, ttl: 300000 } }) // 5 attempts per 5 min per IP (brute-force protection)
  @UseGuards(LocalAuthGuard)
  async login(@Body() _dto: LoginDto, @CurrentUser() user: User) {
    try {
      return await this.authService.startSession(user);
    } catch (err: any) {
      this.logger.error(`[Login] 500 for user ${user?.id ?? '?'}: ${err?.message ?? err}`, err?.stack);
      throw err;
    }
  }

  @Post('2fa/login')
  @Throttle({ default: { limit: 5, ttl: 300000 } })
  async twoFactorLogin(@Body() body: { challenge_token: string; code: string }) {
    return this.authService.completeTwoFactorLogin(body.challenge_token, body.code);
  }

  @Get('2fa/status')
  @UseGuards(JwtAuthGuard)
  async twoFactorStatus(@CurrentUser() user: User) {
    return this.twoFactorService.status(user.id);
  }

  @Post('2fa/setup')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 5, ttl: 300000 } })
  async twoFactorSetup(@CurrentUser() user: User) {
    return this.twoFactorService.setup(user.id);
  }

  @Post('2fa/enable')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 5, ttl: 300000 } })
  async twoFactorEnable(@CurrentUser() user: User, @Body() body: { code: string }) {
    return this.twoFactorService.enable(user.id, body.code);
  }

  @Post('2fa/disable')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 5, ttl: 300000 } })
  async twoFactorDisable(@CurrentUser() user: User, @Body() body: { code: string }) {
    return this.twoFactorService.disable(user.id, body.code);
  }

  @Get('verify-email')
  async verifyEmail(@Query('token') token: string) {
    return this.authService.verifyEmail(token);
  }

  @Post('resend-verification')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 3, ttl: 300000 } }) // 3 per 5 min
  async resendVerification(@CurrentUser() user: User) {
    return this.authService.resendVerificationEmail(user.id);
  }
  @Post('change-password')
  @UseGuards(JwtAuthGuard)
  async changePassword(
    @CurrentUser() user: User,
    @Body() body: { currentPassword: string; newPassword: string },
  ) {
    await this.authService.changePassword(user.id, body.currentPassword, body.newPassword);
    return { message: 'Password updated' };
  }

  @Post('forgot-password')
  @Throttle({ default: { limit: 3, ttl: 90000 } }) // 3 requests per 15 min per IP
  async forgotPassword(@Body() body: { email: string }) {
    return this.authService.forgotPassword(body.email);
  }

  @Post('reset-password')
  @Throttle({ default: { limit: 5, ttl: 300000 } }) // 5 attempts per 5 min
  async resetPassword(@Body() body: { email: string; code: string; newPassword: string }) {
    return this.authService.resetPassword(body);
  }

  @Post('refresh')
  @Throttle({ default: { limit: 10, ttl: 60000 } }) // 10 per min per IP
  async refresh(@Body() body: { refresh_token: string }) {
    return this.authService.refresh(body.refresh_token);
  }

  @Post('logout')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  async logout(@Body() body: { refresh_token?: string }) {
    return this.authService.logout(body.refresh_token ?? '');
  }

  @Post('logout-all')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  async logoutAll(@CurrentUser() user: User) {
    return this.authService.logoutAllForUser(user.id);
  }
}
