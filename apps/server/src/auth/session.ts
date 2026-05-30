import type { FastifyRequest } from 'fastify';
import { config } from '../config.js';
import { verifySession } from './jwt.js';

/** Extracts the authenticated user's id from the session cookie, or null. */
export function getUserIdFromRequest(request: FastifyRequest): string | null {
  const token = request.cookies[config.sessionCookieName];
  if (!token) return null;
  const payload = verifySession(token);
  return payload?.sub ?? null;
}
