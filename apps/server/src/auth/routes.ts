import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { config } from '../config.js';
import { db } from '../db/client.js';
import { users } from '../db/schema.js';
import { signSession, verifySession, SESSION_COOKIE_MAX_AGE } from './jwt.js';

interface GoogleUserInfo {
  id: string;
  email: string;
  name?: string;
  picture?: string;
}

export async function registerAuthRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.get('/auth/google/callback', async (request, reply) => {
    const { token } = await fastify.googleOAuth2.getAccessTokenFromAuthorizationCodeFlow(request);

    const res = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${token.access_token}` },
    });
    if (!res.ok) {
      return reply.code(502).send({ error: 'Failed to fetch Google user info' });
    }
    const info = (await res.json()) as GoogleUserInfo;

    const existing = await db.select().from(users).where(eq(users.googleId, info.id)).limit(1);

    let userId: string;
    if (existing[0]) {
      userId = existing[0].id;
      await db
        .update(users)
        .set({
          email: info.email,
          name: info.name ?? null,
          avatarUrl: info.picture ?? null,
        })
        .where(eq(users.id, userId));
    } else {
      const [inserted] = await db
        .insert(users)
        .values({
          googleId: info.id,
          email: info.email,
          name: info.name ?? null,
          avatarUrl: info.picture ?? null,
        })
        .returning({ id: users.id });
      if (!inserted) {
        return reply.code(500).send({ error: 'Failed to create user' });
      }
      userId = inserted.id;
    }

    const sessionToken = signSession(userId);
    reply.setCookie(config.sessionCookieName, sessionToken, {
      httpOnly: true,
      secure: config.cookieSecure,
      sameSite: config.cookieSameSite,
      path: '/',
      maxAge: SESSION_COOKIE_MAX_AGE,
    });

    return reply.redirect(`${config.webUrl}/dashboard`);
  });

  fastify.post('/auth/logout', async (_request, reply) => {
    reply.clearCookie(config.sessionCookieName, { path: '/' });
    return { ok: true };
  });

  fastify.get('/api/me', async (request, reply) => {
    const token = request.cookies[config.sessionCookieName];
    if (!token) return reply.code(401).send({ error: 'Not authenticated' });

    const payload = verifySession(token);
    if (!payload) return reply.code(401).send({ error: 'Invalid session' });

    const [user] = await db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        avatarUrl: users.avatarUrl,
      })
      .from(users)
      .where(eq(users.id, payload.sub))
      .limit(1);

    if (!user) return reply.code(401).send({ error: 'User not found' });

    return user;
  });
}
