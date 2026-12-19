import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Test } from '@nestjs/testing';
import { SwaggerModule } from '@nestjs/swagger';
import { getMetadataStorage } from 'class-validator';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from '../app.module';
import { API_PREFIX, apiDocumentConfig } from '../app.setup';

/**
 * API contract suite. The OpenAPI description of every endpoint is kept in
 * the repo (openapi.json). If a change adds, removes or reshapes an endpoint
 * without updating it, this test fails and shows the difference, so an API
 * change is always a deliberate, reviewed one. The frontend reads this API,
 * so a silent change here is a broken screen there.
 *
 * After an intended change: npm run contract:update, and commit openapi.json.
 */
const SNAPSHOT = join(__dirname, '..', '..', 'openapi.json');

/** Sorts object keys so the file diffs cleanly. */
function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, stable((value as Record<string, unknown>)[k])]),
    );
  }
  return value;
}

/**
 * What each request body and query accepts, read from the validation rules.
 * The OpenAPI schemas are empty until the Swagger CLI plugin is switched on,
 * so these rules are the part of the contract that is checked today.
 */
function requestRules(): Record<string, Record<string, string[]>> {
  const storage = getMetadataStorage() as unknown as {
    validationMetadatas: Map<
      { name: string },
      {
        propertyName: string;
        type: string;
        name?: string;
        constraints?: unknown[];
        constraintCls?: { name: string };
        each?: boolean;
      }[]
    >;
  };
  const out: Record<string, Record<string, string[]>> = {};
  for (const [target, metas] of storage.validationMetadatas) {
    const props: Record<string, string[]> = (out[target.name] ??= {});
    for (const m of metas) {
      const args = (m.constraints ?? []).map((c) =>
        typeof c === 'function'
          ? (c as { name: string }).name
          : c instanceof RegExp
            ? String(c)
            : JSON.stringify(c),
      );
      const head = m.constraintCls?.name ?? m.name ?? m.type;
      const rule = [head, ...args].join(' ').trim() + (m.each ? ' (each)' : '');
      (props[m.propertyName] ??= []).push(rule);
    }
    for (const k of Object.keys(props)) props[k].sort();
  }
  return out;
}

describe('API contract (OpenAPI snapshot)', () => {
  jest.setTimeout(60_000);

  it('matches the committed openapi.json', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const app = moduleRef.createNestApplication<NestExpressApplication>({
      logger: false,
    });
    app.setGlobalPrefix(API_PREFIX);
    const doc = SwaggerModule.createDocument(app, apiDocumentConfig());
    const contract = { ...doc, 'x-request-rules': requestRules() };
    const current = `${JSON.stringify(stable(contract), null, 2)}\n`;

    if (process.env.UPDATE_CONTRACT === '1' || !existsSync(SNAPSHOT)) {
      writeFileSync(SNAPSHOT, current);
    }
    const committed = readFileSync(SNAPSHOT, 'utf8');
    expect(current).toBe(committed);
    // Every route has a path in the contract (guards against an empty document).
    expect(
      Object.keys((doc as { paths: object }).paths).length,
    ).toBeGreaterThan(30);
  });
});
