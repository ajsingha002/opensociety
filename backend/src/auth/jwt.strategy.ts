import { ExtractJwt, Strategy } from 'passport-jwt';
import { PassportStrategy } from '@nestjs/passport';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AccountStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { resolveJwtSecret } from './auth.module';
import { JwtUserPayload } from './auth.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: resolveJwtSecret(configService),
    });
  }

  async validate(payload: JwtUserPayload) {
    if (!payload?.sub) {
      throw new UnauthorizedException();
    }

    const dbUser = await this.prisma.amenityUser.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        username: true,
        role: true,
        residenceStatus: true,
        accountStatus: true,
      },
    });

    if (!dbUser || dbUser.accountStatus !== AccountStatus.ACTIVE) {
      throw new UnauthorizedException(
        'Your account is inactive or awaiting approval.',
      );
    }

    return {
      sub: dbUser.id,
      username: dbUser.username,
      role: dbUser.role,
      residenceStatus: dbUser.residenceStatus,
    };
  }
}
