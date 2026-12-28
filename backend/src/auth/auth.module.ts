import { Module, Global, Logger } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthService } from './auth.service';
import { JwtStrategy } from './jwt.strategy';
import { RolesGuard } from './roles.guard';

export const DEV_FALLBACK_JWT_SECRET = 'opensociety-local-dev-only-jwt-secret';

export function resolveJwtSecret(configService: ConfigService): string {
  const secret = configService.get<string>('JWT_SECRET');
  if (secret && secret.trim().length > 0) {
    return secret;
  }
  if (configService.get<string>('NODE_ENV') === 'production') {
    throw new Error(
      'JWT_SECRET environment variable must be set in production.',
    );
  }
  Logger.warn(
    'JWT_SECRET is not set; using local development fallback secret. Set JWT_SECRET in .env before deploying.',
    'AuthModule',
  );
  return DEV_FALLBACK_JWT_SECRET;
}

@Global()
@Module({
  imports: [
    ConfigModule,
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        secret: resolveJwtSecret(configService),
        signOptions: { expiresIn: '1d' },
      }),
    }),
  ],
  providers: [AuthService, JwtStrategy, RolesGuard],
  exports: [AuthService, JwtModule, PassportModule, RolesGuard],
})
export class AuthModule {}
