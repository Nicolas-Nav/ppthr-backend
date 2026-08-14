import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtStrategy } from './jwt.strategy';
import { CsrfGuard } from './csrf.guard';
import { UsuariosModule } from '../usuarios/usuarios.module';
import { CorreosModule } from '../correos/correos.module';
import { PrismaModule } from '../../prisma/prisma.module';

@Module({
  imports: [
    UsuariosModule,
    PrismaModule,
    // Para mandar el código del segundo factor a las cuentas ADMIN.
    CorreosModule,
    PassportModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const secret = configService.get<string>('JWT_SECRET');
        if (!secret) {
          throw new Error('JWT_SECRET no está definido');
        }
        return {
          secret,
          // El access token dura poco a propósito: no se puede revocar de
          // golpe, así que se deja vencer y el refresh rotativo lo renueva.
          signOptions: { expiresIn: '15m' },
        };
      },
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtStrategy, CsrfGuard],
  exports: [AuthService, CsrfGuard],
})
export class AuthModule {}
