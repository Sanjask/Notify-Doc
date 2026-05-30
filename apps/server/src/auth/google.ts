import type { FastifyInstance } from 'fastify';
import { fastifyOauth2 } from '@fastify/oauth2';
import { config } from '../config.js';

export async function registerGoogleOAuth(fastify: FastifyInstance): Promise<void> {
  await fastify.register(fastifyOauth2, {
    name: 'googleOAuth2',
    scope: ['email', 'profile', 'openid'],
    credentials: {
      client: {
        id: config.google.clientId,
        secret: config.google.clientSecret,
      },
      auth: fastifyOauth2.GOOGLE_CONFIGURATION,
    },
    startRedirectPath: '/auth/google',
    callbackUri: config.google.callbackUrl,
  });
}
