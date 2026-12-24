import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

type Env = Record<string, string | undefined>;

export const API_PREFIX = 'api/v1';
const DOCS_PATH = `${API_PREFIX}/docs`;

/**
 * Swagger UI is for building the app, not for its users (Story 9.6): it is
 * off in production unless ENABLE_API_DOCS=true says otherwise.
 */
export function apiDocsEnabled(env: Env): boolean {
  if (env.ENABLE_API_DOCS !== undefined) return env.ENABLE_API_DOCS === 'true';
  return env.NODE_ENV !== 'production';
}

/**
 * Express's "trust proxy" from TRUST_PROXY: a hop count ("1"), true/false,
 * or a list of addresses or names Express understands ("loopback"). Unset
 * means the app is reached directly, so the socket address is the client's.
 * The per-address rate limits rely on this being right behind a proxy.
 */
export function trustProxyValue(
  raw: string | undefined,
): boolean | number | string | undefined {
  const value = raw?.trim();
  if (!value) return undefined;
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (/^\d+$/.test(value)) return Number(value);
  return value;
}

/**
 * Headers every response carries (security pass, QA D12). The API serves
 * JSON only, so it allows no content and no framing. The docs page, when
 * it is on, loads its own scripts and is left without a policy.
 */
export function securityHeaders(env: Env) {
  const production = env.NODE_ENV === 'production';
  return (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    if (!req.path.startsWith(`/${DOCS_PATH}`)) {
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'none'; frame-ancestors 'none'",
      );
    }
    if (production) {
      res.setHeader(
        'Strict-Transport-Security',
        'max-age=31536000; includeSubDomains',
      );
    }
    next();
  };
}

/** The header Vercel adds to every /api request it forwards (apps/frontend/vercel.json). */
export const PROXY_SECRET_HEADER = 'x-finpilot-proxy-secret';
const HEALTH_PATH = `/${API_PREFIX}/health`;

const digest = (value: string) => createHash('sha256').update(value).digest();

/**
 * Refuses requests that did not come through Vercel, when PROXY_SHARED_SECRET
 * is set. Without it, anyone could call the Render address directly and set
 * X-Forwarded-For themselves, which TRUST_PROXY then believes, and so get round
 * the per-address limits. The health check stays open for Render's own probe.
 * The answer is a plain 404, so the address gives nothing away.
 */
export function requireProxySecret(env: Env) {
  const secret = env.PROXY_SHARED_SECRET?.trim();
  return (req: Request, res: Response, next: NextFunction) => {
    if (!secret || req.path === HEALTH_PATH) return next();
    const sent = req.get(PROXY_SECRET_HEADER) ?? '';
    // Compare digests so the check takes the same time whatever was sent.
    if (timingSafeEqual(digest(sent), digest(secret))) return next();
    res
      .status(404)
      .json({ error: { code: 'NOT_FOUND', message: 'Not found' } });
  };
}

/** Everything main.ts sets on the app, in one place so tests can use it too. */
export function configureApp(
  app: NestExpressApplication,
  env: Env = process.env,
): void {
  const trustProxy = trustProxyValue(env.TRUST_PROXY);
  if (trustProxy !== undefined) app.set('trust proxy', trustProxy);
  app.disable('x-powered-by');
  app.use(securityHeaders(env));
  app.use(requireProxySecret(env));

  app.setGlobalPrefix(API_PREFIX);
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  if (apiDocsEnabled(env)) {
    const documentFactory = () =>
      SwaggerModule.createDocument(app, apiDocumentConfig());
    SwaggerModule.setup(DOCS_PATH, app, documentFactory);
  }
}

/** The OpenAPI description, shared with the API contract test. */
export function apiDocumentConfig() {
  return new DocumentBuilder()
    .setTitle('FinPilot API')
    .setDescription('The FinPilot API description')
    .setVersion('1.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
      'JWT-auth', // This name is important
    )
    .build();
}
