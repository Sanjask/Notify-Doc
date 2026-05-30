import 'dotenv/config';

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is required (set it in apps/server/.env)`);
  }
  return value;
}

const isProduction = process.env.NODE_ENV === 'production';

export const config = {
  port: Number(process.env.PORT ?? 1234),
  host: process.env.HOST ?? 'localhost',
  isProduction,
  databaseUrl: required('DATABASE_URL'),
  jwtSecret: required('JWT_SECRET'),
  google: {
    clientId: required('GOOGLE_CLIENT_ID'),
    clientSecret: required('GOOGLE_CLIENT_SECRET'),
    callbackUrl:
      process.env.GOOGLE_OAUTH_CALLBACK_URL ?? 'http://localhost:1234/auth/google/callback',
  },
  webUrl: process.env.WEB_URL ?? 'http://localhost:5173',
  sessionCookieName: 'notify_session',
  // Cross-site cookies require Secure + SameSite=None. In dev (same localhost
  // origin via Vite proxy) we use Lax + non-secure so cookies actually attach.
  cookieSecure: isProduction,
  cookieSameSite: (isProduction ? 'none' : 'lax') as 'none' | 'lax',
  // Comma-separated list of allowed origins for CORS. Leave unset in dev
  // (Vite proxy makes the frontend same-origin).
  corsOrigins:
    process.env.CORS_ORIGINS?.split(',')
      .map((s) => s.trim())
      .filter(Boolean) ?? null,
} as const;
