/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
import 'reflect-metadata';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

/**
 * Story 1.7, the part that can be proven without a database: a rule about
 * every route in the app, so a new endpoint cannot quietly skip it.
 *
 * - every route needs a signed-in session, except a short, named list
 * - no route takes a user id as a path parameter
 * - no request body or query shape has a user id field
 *
 * The cross-user behaviour itself (a second person getting not-found) is in
 * test/isolation.e2e-spec.ts, which needs the test database.
 */
const SRC = join(__dirname, '..');

/** Routes that are public by design, as "METHOD /path". */
const PUBLIC = new Set([
  'GET /auth/health',
  'POST /auth/register',
  'POST /auth/login',
  'POST /auth/refresh',
  'POST /auth/reset/request',
  'POST /auth/reset/confirm',
  'POST /auth/verify',
  'GET /health',
]);

const METHODS: Record<number, string> = {
  0: 'GET',
  1: 'POST',
  2: 'PUT',
  3: 'DELETE',
  4: 'PATCH',
};

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'generated' || name === 'node_modules') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const files = walk(SRC);

interface Route {
  key: string;
  guarded: boolean;
  path: string;
}

function routesOf(): Route[] {
  const routes: Route[] = [];
  for (const file of files.filter((f) => f.endsWith('.controller.ts'))) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require(file);
    for (const Controller of Object.values<any>(mod)) {
      if (typeof Controller !== 'function') continue;
      const base = Reflect.getMetadata('path', Controller);
      if (base === undefined) continue;
      const classGuards: unknown[] =
        Reflect.getMetadata('__guards__', Controller) ?? [];

      for (const name of Object.getOwnPropertyNames(Controller.prototype)) {
        const handler = Controller.prototype[name];
        if (typeof handler !== 'function') continue;
        const method = Reflect.getMetadata('method', handler);
        if (method === undefined) continue;
        const sub: string = Reflect.getMetadata('path', handler) ?? '';
        const guards: unknown[] = [
          ...classGuards,
          ...(Reflect.getMetadata('__guards__', handler) ?? []),
        ];
        const path =
          `/${[base, sub].join('/')}`.replace(/\/+/g, '/').replace(/\/$/, '') ||
          '/';
        routes.push({
          key: `${METHODS[method]} ${path}`,
          guarded: guards.includes(JwtAuthGuard),
          path,
        });
      }
    }
  }
  return routes;
}

describe('data isolation by construction (Story 1.7)', () => {
  const routes = routesOf();

  it('finds the app routes', () => {
    expect(routes.length).toBeGreaterThan(50);
  });

  it('requires a session on every route except the named public ones', () => {
    const open = routes.filter((r) => !r.guarded).map((r) => r.key);
    expect(open.filter((k) => !PUBLIC.has(k))).toEqual([]);
  });

  it('keeps the public list honest: each entry is a real route', () => {
    const keys = new Set(routes.map((r) => r.key));
    for (const p of PUBLIC) expect(keys.has(p)).toBe(true);
  });

  it('never takes a user id from the path', () => {
    expect(routes.filter((r) => /:user_?id/i.test(r.path))).toEqual([]);
  });

  it('never accepts a user id in a request shape', () => {
    const offenders: string[] = [];
    for (const file of files.filter((f) => /[\\/]dto[\\/].*\.ts$/.test(f))) {
      if (file.endsWith('.spec.ts')) continue;
      if (/\buserId\b/.test(readFileSync(file, 'utf8'))) {
        offenders.push(relative(SRC, file));
      }
    }
    expect(offenders).toEqual([]);
  });
});
