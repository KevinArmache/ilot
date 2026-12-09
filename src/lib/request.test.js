import { describe, expect, it } from 'vitest';
import { clientIp } from './request.js';

describe('clientIp', () => {
  it('prend la première adresse de x-forwarded-for', () => {
    expect(clientIp(new Headers({ 'x-forwarded-for': '41.202.10.7, 10.0.0.1' }))).toBe('41.202.10.7');
  });

  it('se rabat sur x-real-ip', () => {
    expect(clientIp(new Headers({ 'x-real-ip': ' 197.149.1.2 ' }))).toBe('197.149.1.2');
  });

  it('renvoie "unknown" sans en-tête exploitable', () => {
    expect(clientIp(new Headers({ 'x-forwarded-for': ' , ' }))).toBe('unknown');
    expect(clientIp(new Headers())).toBe('unknown');
  });
});
