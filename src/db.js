import pg from 'pg';
import {
    DATABASE_URL,
    DB_DATABASE,
    DB_HOST,
    DB_PASSWORD,
    DB_PORT,
    DB_USER,
} from './config.js';

// En la nube (Render) existe DATABASE_URL y se conecta a Neon.
// En tu PC no existe, y se conecta a tu Postgres local como siempre.
export const pool = DATABASE_URL
    ? new pg.Pool({
          connectionString: DATABASE_URL,
          ssl: { rejectUnauthorized: false },
      })
    : new pg.Pool({
          user: DB_USER,
          host: DB_HOST,
          password: DB_PASSWORD,
          database: DB_DATABASE,
          port: DB_PORT,
      });