import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AccountStatus, UserRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ROLES_KEY } from './roles.decorator';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredRoles = this.reflector.getAllAndOverride<UserRole[]>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context
      .switchToHttp()
      .getRequest<{ user?: { sub?: string; role?: UserRole } }>();
    const userId = request.user?.sub;
    if (!userId) {
      throw new UnauthorizedException('Authentication required.');
    }

    const dbUser = await this.prisma.amenityUser.findUnique({
      where: { id: userId },
      select: { role: true, accountStatus: true },
    });

    if (!dbUser) {
      throw new UnauthorizedException('User account no longer exists.');
    }

    if (dbUser.accountStatus && dbUser.accountStatus !== AccountStatus.ACTIVE) {
      throw new UnauthorizedException('User account is not active.');
    }

    request.user = { ...request.user, role: dbUser.role };

    if (!requiredRoles.includes(dbUser.role)) {
      throw new ForbiddenException(
        'You do not have permission to perform this action.',
      );
    }

    return true;
  }
}
