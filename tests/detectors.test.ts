import { describe, expect, it } from 'vitest';
import { detectSensitiveData, passesIbanMod97, passesLuhn } from '../src/engine';

function makeFakeJwt(payload: Record<string, unknown>): string {
  const encode = (obj: unknown) => {
    const bytes = new TextEncoder().encode(JSON.stringify(obj));
    let binary = '';
    for (const b of bytes) binary += String.fromCharCode(b);
    return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
  };
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const body = encode(payload);
  return `${header}.${body}.FAKE_SIG_0123456789`;
}

describe('Sensitive data detectors', () => {
  it('detects emails and ignores placeholders', () => {
    const res = detectSensitiveData('Reach out to dev.fake@example.test or [EMAIL_1].');
    expect(res).toHaveLength(1);
    expect(res[0]?.type).toBe('email');
    expect(res[0]?.severity).toBe('medium');
    expect(res[0]?.value).toBe('dev.fake@example.test');
  });

  it('detects Pakistani mobile/landline and international phones, rejecting short digits', () => {
    const res = detectSensitiveData(
      'PK mobile 0300-1234567, intl +1 (415) 555-0199, not a phone: 12345.',
    );
    const phones = res.filter((f) => f.type === 'phone');
    expect(phones).toHaveLength(2);
    expect(phones[0]?.severity).toBe('medium');
  });

  it('validates credit cards via Luhn (accepts valid test card, rejects invalid checksum)', () => {
    expect(passesLuhn('4111111111111111')).toBe(true);
    expect(passesLuhn('4111111111111112')).toBe(false);
    expect(passesLuhn('0000000000000000')).toBe(false);

    const res = detectSensitiveData('Valid fake card: 4111-1111-1111-1111; invalid: 4111-1111-1111-1112');
    const cards = res.filter((f) => f.type === 'credit_card');
    expect(cards).toHaveLength(1);
    expect(cards[0]?.severity).toBe('high');
    expect(cards[0]?.value).toBe('4111-1111-1111-1111');
  });

  it('validates IBAN via ISO 7064 mod-97 (positive and negative)', () => {
    // Standard test IBANs (DE89 3704 0044 0532 0130 00 is a well-known mod-97 valid test IBAN)
    expect(passesIbanMod97('DE89370400440532013000')).toBe(true);
    expect(passesIbanMod97('DE89370400440532013001')).toBe(false);

    const res = detectSensitiveData('IBAN: DE89 3704 0044 0532 0130 00 bad: DE89 3704 0044 0532 0130 01');
    const ibans = res.filter((f) => f.type === 'iban');
    expect(ibans).toHaveLength(1);
    expect(ibans[0]?.severity).toBe('high');
  });

  it('detects Pakistan CNIC and US SSN with negative boundaries', () => {
    const res = detectSensitiveData('CNIC: 42101-0000000-1, SSN: 123-45-6789, invalid SSN: 000-45-6789');
    expect(res.find((f) => f.type === 'pk_cnic')?.value).toBe('42101-0000000-1');
    const ssns = res.filter((f) => f.type === 'us_ssn');
    expect(ssns).toHaveLength(1);
    expect(ssns[0]?.value).toBe('123-45-6789');
  });

  it('detects IPv4 addresses and ignores invalid octets or version numbers', () => {
    const res = detectSensitiveData('Host 198.51.100.42, invalid 999.10.1.1, version v1.2.3.4');
    const ips = res.filter((f) => f.type === 'ipv4');
    expect(ips).toHaveLength(1);
    expect(ips[0]?.value).toBe('198.51.100.42');
  });

  it('detects API keys across OpenAI, AWS, GitHub, Google, Stripe, Slack, and Bearer', () => {
    const text = [
      'sk-proj-FAKE00000000000000000000000000',
      'AKIAFAKE000000001234',
      'ghp_FAKE0000000000000000000000000000',
      'github_pat_FAKE00000000000000000000000000',
      'AIzaSyFAKE00000000000000000000000000000',
      'sk_live_FAKE0000000000000000',
      'xoxb-FAKE-00000000000-000000000000',
      'Bearer FAKE_BEARER_TOKEN_1234567890',
    ].join('\n');
    const res = detectSensitiveData(text);
    const keys = res.filter((f) => f.type === 'api_key');
    expect(keys).toHaveLength(8);
    expect(keys.every((k) => k.severity === 'critical')).toBe(true);
  });

  it('decodes JWT payloads and escalates severity when role is service_role', () => {
    const anonJwt = makeFakeJwt({ role: 'anon', iss: 'demo' });
    const serviceJwt = makeFakeJwt({ role: 'service_role', iss: 'demo' });

    const resAnon = detectSensitiveData(`anon=${anonJwt}`);
    expect(resAnon[0]?.type).toBe('jwt');
    expect(resAnon[0]?.severity).toBe('high');

    const resService = detectSensitiveData(`srv=${serviceJwt}`);
    expect(resService[0]?.type).toBe('jwt');
    expect(resService[0]?.severity).toBe('critical');
    expect(resService[0]?.reason).toContain('service_role');
  });

  it('detects PEM private keys, database URIs, and password sentences', () => {
    const text = `-----BEGIN RSA PRIVATE KEY-----\nMIIEFAKEKEYDATA\n-----END RSA PRIVATE KEY-----\npostgres://user:FAKE_PASS@db.example.invalid:5432/app\nmy password is FAKE_Secret_99!`;
    const res = detectSensitiveData(text);
    expect(res.some((f) => f.type === 'pem_key' && f.severity === 'critical')).toBe(true);
    expect(res.some((f) => f.type === 'db_url' && f.severity === 'critical')).toBe(true);
    expect(res.some((f) => f.type === 'password_phrase' && f.value === 'FAKE_Secret_99!')).toBe(true);
  });

  it('detects high-entropy secrets near keywords while avoiding low-entropy false positives', () => {
    const res = detectSensitiveData(
      'secret_key=Xy9Kp2Lm8Qr4Tv7Wx3Za6Bc1De5Fg0Hj\napi_key=aaaaaaaaaaaaaaaaaaaa\ntoken=example_placeholder_text',
    );
    const entropyFindings = res.filter((f) => f.type === 'high_entropy_secret');
    expect(entropyFindings).toHaveLength(1);
    expect(entropyFindings[0]?.value).toBe('Xy9Kp2Lm8Qr4Tv7Wx3Za6Bc1De5Fg0Hj');
  });

  it('honors ignore lists by type and value', () => {
    const res = detectSensitiveData('Email: a.fake@example.test and b.fake@example.test', {
      ignoredValues: new Set(['a.fake@example.test']),
    });
    expect(res).toHaveLength(1);
    expect(res[0]?.value).toBe('b.fake@example.test');

    const none = detectSensitiveData('Email: a.fake@example.test', {
      ignoredTypes: new Set(['email']),
    });
    expect(none).toHaveLength(0);
  });
});
