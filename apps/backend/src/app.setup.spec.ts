import { apiDocsEnabled, trustProxyValue } from './app.setup';

describe('app setup', () => {
  it('turns the API docs off in production unless asked for (QA D11)', () => {
    expect(apiDocsEnabled({ NODE_ENV: 'production' })).toBe(false);
    expect(apiDocsEnabled({ NODE_ENV: 'development' })).toBe(true);
    expect(apiDocsEnabled({})).toBe(true);
    expect(
      apiDocsEnabled({ NODE_ENV: 'production', ENABLE_API_DOCS: 'true' }),
    ).toBe(true);
    expect(
      apiDocsEnabled({ NODE_ENV: 'development', ENABLE_API_DOCS: 'false' }),
    ).toBe(false);
  });

  it('reads TRUST_PROXY as Express expects it', () => {
    expect(trustProxyValue(undefined)).toBeUndefined();
    expect(trustProxyValue('')).toBeUndefined();
    expect(trustProxyValue('1')).toBe(1);
    expect(trustProxyValue('true')).toBe(true);
    expect(trustProxyValue('false')).toBe(false);
    expect(trustProxyValue('loopback')).toBe('loopback');
  });
});
