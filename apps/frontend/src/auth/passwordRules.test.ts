import { describe, expect, it } from 'vitest';
import { passwordProblem } from './passwordRules';

describe('passwordProblem', () => {
  it('accepts a password that meets every rule', () => {
    expect(passwordProblem('Smoke-test-only-9')).toBeNull();
  });

  it('asks for length first', () => {
    expect(passwordProblem('Ab1!')).toBe('Use at least 10 characters.');
    expect(passwordProblem(`Aa1!${'x'.repeat(61)}`)).toBe('Use 64 characters or fewer.');
  });

  it('names exactly what is missing, in plain words', () => {
    expect(passwordProblem('smoke-test-only-pass-1')).toBe('Add an uppercase letter.');
    expect(passwordProblem('abcdefghijk')).toBe('Add an uppercase letter, a digit and a special character.');
    expect(passwordProblem('ABCDEFGHIJ1!')).toBe('Add a lowercase letter.');
    expect(passwordProblem('Abcdefghij!')).toBe('Add a digit.');
    expect(passwordProblem('Abcdefghij1')).toBe('Add a special character.');
  });

  it('matches the API rules for the boundaries', () => {
    expect(passwordProblem('Abcdefgh1!')).toBeNull(); // exactly 10
    expect(passwordProblem(`Aa1!${'x'.repeat(60)}`)).toBeNull(); // exactly 64
  });
});
