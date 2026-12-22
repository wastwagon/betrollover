import { base32Decode, base32Encode, generateTotpSecret, totpAuthUrl, totpCode, verifyTotp } from './totp.util';

describe('totp.util', () => {
  // RFC 6238 Appendix B test secret ("12345678901234567890"), truncated to 6 digits.
  const rfcSecret = base32Encode(Buffer.from('12345678901234567890'));

  it('matches the RFC 6238 SHA-1 test vectors', () => {
    expect(totpCode(rfcSecret, 59_000)).toBe('287082');
    expect(totpCode(rfcSecret, 1111111109_000)).toBe('081804');
    expect(totpCode(rfcSecret, 1234567890_000)).toBe('005924');
    expect(totpCode(rfcSecret, 2000000000_000)).toBe('279037');
  });

  it('round-trips base32', () => {
    const buf = Buffer.from('hello betrollover');
    expect(base32Decode(base32Encode(buf)).toString()).toBe('hello betrollover');
  });

  it('accepts codes within one step of drift and rejects others', () => {
    const secret = generateTotpSecret();
    const now = 1_800_000_000_000;
    expect(verifyTotp(secret, totpCode(secret, now), now)).toBe(true);
    expect(verifyTotp(secret, totpCode(secret, now - 30_000), now)).toBe(true);
    expect(verifyTotp(secret, totpCode(secret, now - 90_000), now)).toBe(false);
    expect(verifyTotp(secret, 'abcdef', now)).toBe(false);
  });

  it('builds an otpauth URL authenticator apps understand', () => {
    const url = totpAuthUrl('JBSWY3DPEHPK3PXP', 'user@example.com', 'BetRollover');
    expect(url).toContain('otpauth://totp/BetRollover%3Auser%40example.com?');
    expect(url).toContain('secret=JBSWY3DPEHPK3PXP');
    expect(url).toContain('issuer=BetRollover');
  });
});
