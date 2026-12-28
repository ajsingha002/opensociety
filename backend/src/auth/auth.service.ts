import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ResidenceStatus, UserRole } from '@prisma/client';

export interface JwtUserPayload {
  sub: string;
  username: string;
  role: UserRole;
  residenceStatus: ResidenceStatus;
}

@Injectable()
export class AuthService {
  constructor(private jwtService: JwtService) {}

  async generateToken(user: {
    id: string;
    username: string;
    role: UserRole;
    residenceStatus: ResidenceStatus;
  }): Promise<{ access_token: string }> {
    const payload: JwtUserPayload = {
      sub: user.id,
      username: user.username,
      role: user.role,
      residenceStatus: user.residenceStatus,
    };
    return {
      access_token: await this.jwtService.signAsync(payload),
    };
  }
}
