import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Auth, DecodedIdToken } from 'firebase-admin/auth';
import type { Model } from 'mongoose';
import { User, type UserDocument } from '../users/user.schema.js';
import type { LoginResponseDto, UserResponseDto } from './dto/login-response.dto.js';
import { FIREBASE_AUTH } from './firebase-auth.provider.js';
import { invalidSession, TokenService } from './token.service.js';
import { withCode } from '../common/error-catalog.js';

export const SESSION_SECONDS = 24 * 60 * 60; // RNF-01

const invalidGoogleToken = () =>
  withCode('INVALID_GOOGLE_TOKEN', new UnauthorizedException('ID Token inválido o vencido'));

interface Identity {
  uid: string;
  email: string;
  name?: string;
  picture?: string;
}

// Usuario fijo de la sesión de prueba (paquete 1.1.4). Solo se usa si DevSessionModule está activo.
export const DEV_IDENTITY: Identity = {
  uid: 'dev-session-user',
  email: 'prueba@aequo.local',
  name: 'Usuario de prueba',
};

@Injectable()
export class AuthService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    @Inject(TokenService) private readonly tokens: TokenService,
    @Inject(FIREBASE_AUTH) private readonly firebaseAuth: Auth,
  ) {}

  /** Verifica el ID Token de Firebase una sola vez; la sesión posterior es el JWT propio. */
  async verifyIdToken(
    idToken: string,
  ): Promise<DecodedIdToken & { email: string }> {
    let decoded: DecodedIdToken;
    try {
      decoded = await this.firebaseAuth.verifyIdToken(idToken, true);
    } catch (error) {
      // Solo los errores de token son 401; los de red u otros se propagan como 500.
      if ((error as { code?: string }).code?.startsWith('auth/')) {
        throw invalidGoogleToken();
      }
      throw error;
    }
    if (!decoded.email) {
      throw invalidGoogleToken();
    }
    return { ...decoded, email: decoded.email };
  }

  generateJwt(user: UserDocument): string {
    return this.tokens.generate(user.id);
  }

  /** Crea el usuario la primera vez y lo recupera después, siempre por UID de Firebase. */
  async login(idToken: string): Promise<LoginResponseDto> {
    return this.openSession(await this.verifyIdToken(idToken));
  }

  /** Sesión del usuario de prueba, sin verificar ningún token. La ruta que la expone solo existe en desarrollo. */
  devLogin(): Promise<LoginResponseDto> {
    return this.openSession(DEV_IDENTITY);
  }

  /**
   * Perfil del usuario dueño de la sesión. Si el usuario ya no existe (por ejemplo, cuenta eliminada),
   * su JWT deja de ser una sesión válida.
   */
  async getProfile(userId: string): Promise<UserResponseDto> {
    const user = await this.users.findById(userId);
    if (!user) {
      throw invalidSession();
    }
    return this.toProfile(user);
  }

  /**
   * Elimina la cuenta y toda la información del usuario. Borra los documentos de TODA colección que lo
   * referencie con `userId` (se descubren solas, así que las colecciones futuras quedan cubiertas) y al
   * final el propio usuario: si algo falla a medias, el usuario sigue existiendo y se puede reintentar.
   * Es idempotente: eliminar una cuenta que ya no existe no es un error.
   */
  async deleteAccount(userId: string): Promise<void> {
    const { db } = this.users;
    for (const name of db.modelNames()) {
      const model = db.model(name);
      if (model !== this.users && model.schema.path('userId')) {
        await model.deleteMany({ userId });
      }
    }
    await this.users.deleteOne({ _id: userId });
  }

  // Solo los datos que el cliente puede ver: nunca el UID de Firebase ni campos internos.
  private toProfile(user: UserDocument): UserResponseDto {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      photoUrl: user.photoUrl,
      memberSince: user.createdAt.toISOString(),
    };
  }

  private async openSession({
    uid,
    email,
    name,
    picture,
  }: Identity): Promise<LoginResponseDto> {
    const user = await this.users
      .findOneAndUpdate(
        { firebaseUid: uid },
        {
          $setOnInsert: {
            name: name || email.split('@')[0],
            email,
            photoUrl: picture ?? null,
          },
        },
        { upsert: true, returnDocument: 'after' },
      )
      .orFail();

    return {
      accessToken: this.generateJwt(user),
      expiresIn: SESSION_SECONDS,
      user: this.toProfile(user),
    };
  }
}
