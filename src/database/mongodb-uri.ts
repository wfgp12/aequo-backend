export const DATABASE_NAME = 'aequo';

interface MongoConnection {
  user: string;
  password: string;
  host: string;
}

/** Arma la URI de Atlas; usuario y clave se codifican, así que pueden tener caracteres especiales. */
export function buildMongoUri({ user, password, host }: MongoConnection): string {
  return `mongodb+srv://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}/${DATABASE_NAME}?retryWrites=true&w=majority`;
}
