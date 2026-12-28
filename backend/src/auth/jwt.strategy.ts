import { ExtractJwt, Strategy } from 'passport-jwt';
import { PassportStrategy } from '@nestjs/passport';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { resolveJwtSecret } from './auth.module';
import { JwtUserPayload } from './auth.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(configService: ConfigService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: resolveJwtSecret(configService),
    });
  }

  validate(payload: JwtUserPayload) {
    if (!payload?.sub) {
      throw new UnauthorizedException();
    }
    return {
      sub: payload.sub,
      username: payload.username,
      role: payload.role,
      residenceStatus: payload.residenceStatus,
    };
  }
}
