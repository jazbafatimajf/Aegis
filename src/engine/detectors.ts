import type { DetectorType, Finding, Severity } from './contracts';
import {
  decodeJwtPayload,
  isValidIpv4,
  passesIbanMod97,
  passesLuhn,
  shannonEntropy,
} from './validators';

interface RawCandidate {
  type: DetectorType;
  severity: Severity;
  start: number;
  end: number;
  value: string;
  reason: string;
}

const SEVERITY_RANK: Record<Severity, number> = {
  critical: 3,
  high: 2,
  medium: 1,
};

const PLACEHOLDER_PREFIX: Record<DetectorType, string> = {
  email: 'EMAIL',
  phone: 'PHONE',
  credit_card: 'CARD',
  iban: 'IBAN',
  pk_cnic: 'CNIC',
  us_ssn: 'SSN',
  ipv4: 'IP',
  api_key: 'KEY',
  jwt: 'JWT',
  pem_key: 'PEM_KEY',
  db_url: 'DB_URL',
  password_phrase: 'PASSWORD',
  high_entropy_secret: 'SECRET',
  contextual_pii: 'PII',
};

export interface DetectOptions {
  ignoredTypes?: ReadonlySet<DetectorType>;
  ignoredValues?: ReadonlySet<string>;
}

const PLACEHOLDER_TOKEN_RE = /^\[[A-Z_]+_\d+\]$/;

function pushMatches(
  text: string,
  regex: RegExp,
  handler: (match: RegExpExecArray) => RawCandidate | null,
  out: RawCandidate[],
) {
  regex.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (match[0].length === 0) {
      regex.lastIndex++;
      continue;
    }
    const candidate = handler(match);
    if (candidate && !PLACEHOLDER_TOKEN_RE.test(candidate.value)) {
      out.push(candidate);
    }
  }
}

export function detectSensitiveData(text: string, options: DetectOptions = {}): Finding[] {
  if (!text) return [];

  const candidates: RawCandidate[] = [];

  // 1. PEM Private Key Blocks
  pushMatches(
    text,
    /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----/g,
    (m) => ({
      type: 'pem_key',
      severity: 'critical',
      start: m.index,
      end: m.index + m[0].length,
      value: m[0],
      reason: 'Private cryptographic key block (PEM) should never leave your device.',
    }),
    candidates,
  );

  // 2. Database Connection URLs with embedded credentials
  pushMatches(
    text,
    /(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|amqp|mssql):\/\/[^:\s/@]+:[^@\s/]+@[^\s"'`<>]+/gi,
    (m) => ({
      type: 'db_url',
      severity: 'critical',
      start: m.index,
      end: m.index + m[0].length,
      value: m[0],
      reason: 'Database connection URI contains embedded username and password.',
    }),
    candidates,
  );

  // 3. JWTs with payload inspection (escalate if role === 'service_role')
  pushMatches(
    text,
    /\beyJ[A-Za-z0-9_-]{6,}\.eyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\b/g,
    (m) => {
      const payload = decodeJwtPayload(m[0]);
      if (!payload) return null;
      const role = typeof payload.role === 'string' ? payload.role : undefined;
      const isServiceRole =
        role === 'service_role' ||
        (Array.isArray(payload.roles) && payload.roles.includes('service_role'));
      return {
        type: 'jwt',
        severity: isServiceRole ? 'critical' : 'high',
        start: m.index,
        end: m.index + m[0].length,
        value: m[0],
        reason: isServiceRole
          ? 'JWT carries elevated "service_role" claim that bypasses row-level security.'
          : 'JSON Web Token (JWT) carries encoded session or identity claims.',
      };
    },
    candidates,
  );

  // 4. API keys & provider tokens
  const keyRules: Array<{ regex: RegExp; label: string }> = [
    { regex: /\bsk-(?:proj-|svcacct-|live-|test-)?[A-Za-z0-9_-]{20,}\b/g, label: 'OpenAI-style secret key' },
    { regex: /\bAKIA[0-9A-Z]{16}\b/g, label: 'AWS Access Key ID' },
    { regex: /\bghp_[A-Za-z0-9]{20,}\b/g, label: 'GitHub Personal Access Token' },
    { regex: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, label: 'GitHub fine-grained token' },
    { regex: /\bAIza[0-9A-Za-z_-]{35}\b/g, label: 'Google API key' },
    { regex: /\b(?:sk|rk)_live_[0-9A-Za-z]{16,}\b/g, label: 'Stripe live key' },
    { regex: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g, label: 'Slack API token' },
    { regex: /\bBearer\s+([A-Za-z0-9._~+/=-]{16,})/g, label: 'HTTP Bearer authorization token' },
  ];

  for (const rule of keyRules) {
    pushMatches(
      text,
      rule.regex,
      (m) => ({
        type: 'api_key',
        severity: 'critical',
        start: m.index,
        end: m.index + m[0].length,
        value: m[0],
        reason: `${rule.label} detected; exposing it grants third-party API access.`,
      }),
      candidates,
    );
  }

  // 5. Passwords stated in natural language or key/value assignments
  pushMatches(
    text,
    /(?:my\s+password\s+is|password\s+is|password\s*[:=]|passcode\s*[:=]|pin\s+is)\s+["']?([^\s"',;\n]{4,})["']?/gi,
    (m) => {
      const secretVal = m[1];
      if (!secretVal) return null;
      if (PLACEHOLDER_TOKEN_RE.test(secretVal)) return null;
      const offset = m[0].lastIndexOf(secretVal);
      const start = m.index + (offset >= 0 ? offset : 0);
      return {
        type: 'password_phrase',
        severity: 'critical',
        start,
        end: start + secretVal.length,
        value: secretVal,
        reason: 'Inline password or passcode detected in plain text.',
      };
    },
    candidates,
  );

  // 6. High-entropy strings near secret-related keywords
  pushMatches(
    text,
    /\b(?:api[_-]?key|secret(?:_key)?|token|auth(?:_token)?|private[_-]?key|access[_-]?key|client[_-]?secret|signing[_-]?key)\b\s*[:=]\s*["']?([A-Za-z0-9+/=_-]{16,})["']?/gi,
    (m) => {
      const token = m[1];
      if (!token) return null;
      if (PLACEHOLDER_TOKEN_RE.test(token)) return null;
      // Avoid obvious placeholder words like "your_api_key_here" or single-case snake_case words
      const hasMixedClasses =
        (/[a-z]/.test(token) && /[A-Z]/.test(token)) ||
        (/[A-Za-z]/.test(token) && /\d/.test(token));
      const entropy = shannonEntropy(token);
      if (!hasMixedClasses || entropy < 3.4) return null;

      const offset = m[0].lastIndexOf(token);
      const start = m.index + (offset >= 0 ? offset : 0);
      return {
        type: 'high_entropy_secret',
        severity: 'critical',
        start,
        end: start + token.length,
        value: token,
        reason: `High-entropy secret (${entropy.toFixed(1)} bits/char) near credential keyword.`,
      };
    },
    candidates,
  );

  // 7. Credit cards (Luhn-validated)
  pushMatches(
    text,
    /(?<![\d-])(?:\d[\s-]?){13,18}\d(?![\d-])/g,
    (m) => {
      const raw = m[0].trim();
      const digitsOnly = raw.replace(/[\s-]/g, '');
      if (digitsOnly.length < 13 || digitsOnly.length > 19) return null;
      if (!passesLuhn(digitsOnly)) return null;
      const start = m.index + m[0].indexOf(raw);
      return {
        type: 'credit_card',
        severity: 'high',
        start,
        end: start + raw.length,
        value: raw,
        reason: 'Payment card number passed Luhn checksum validation.',
      };
    },
    candidates,
  );

  // 8. IBAN (ISO 7064 mod-97 validated)
  pushMatches(
    text,
    /\b[A-Z]{2}\d{2}(?:[\s]?[A-Z0-9]{4}){2,7}(?:[\s]?[A-Z0-9]{1,4})?\b/g,
    (m) => {
      const raw = m[0].trim();
      if (!passesIbanMod97(raw)) return null;
      return {
        type: 'iban',
        severity: 'high',
        start: m.index,
        end: m.index + raw.length,
        value: raw,
        reason: 'International Bank Account Number (IBAN) passed mod-97 validation.',
      };
    },
    candidates,
  );

  // 9. Pakistan CNIC (#####-#######-#)
  pushMatches(
    text,
    /\b\d{5}-\d{7}-\d\b/g,
    (m) => ({
      type: 'pk_cnic',
      severity: 'high',
      start: m.index,
      end: m.index + m[0].length,
      value: m[0],
      reason: 'Pakistan National Identity Card (CNIC) format detected.',
    }),
    candidates,
  );

  // 10. US SSN (###-##-####)
  pushMatches(
    text,
    /\b(?!000|666|9\d{2})\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b/g,
    (m) => ({
      type: 'us_ssn',
      severity: 'high',
      start: m.index,
      end: m.index + m[0].length,
      value: m[0],
      reason: 'US Social Security Number (SSN) pattern detected.',
    }),
    candidates,
  );

  // 11. Email addresses
  pushMatches(
    text,
    /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    (m) => ({
      type: 'email',
      severity: 'medium',
      start: m.index,
      end: m.index + m[0].length,
      value: m[0],
      reason: 'Email address (personal contact identifier).',
    }),
    candidates,
  );

  // 12. Phone numbers (Pakistani mobile/landline + international formats)
  pushMatches(
    text,
    /(?:(?:\+92|0092|0)3\d{2}[\s-]?\d{7}|(?:\+92|0)[\s-]?(?:21|42|51|61|91)[\s-]?\d{7,8}|\+\d{1,3}[\s.-]?\(?\d{2,4}\)?[\s.-]?\d{3,4}[\s.-]?\d{3,4})\b/g,
    (m) => {
      const raw = m[0].trim();
      const digits = raw.replace(/\D/g, '');
      if (digits.length < 10 || digits.length > 15) return null;
      return {
        type: 'phone',
        severity: 'medium',
        start: m.index,
        end: m.index + raw.length,
        value: raw,
        reason: 'Phone number detected (personal contact identifier).',
      };
    },
    candidates,
  );

  // 13. IPv4 addresses
  pushMatches(
    text,
    /(?<![vV\d.])\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b(?!\.\d)/g,
    (m) => {
      if (!isValidIpv4(m[0])) return null;
      return {
        type: 'ipv4',
        severity: 'medium',
        start: m.index,
        end: m.index + m[0].length,
        value: m[0],
        reason: 'IPv4 network address detected.',
      };
    },
    candidates,
  );

  // Filter ignored types/values before resolving overlaps
  const filtered = candidates.filter((c) => {
    if (options.ignoredTypes?.has(c.type)) return false;
    if (options.ignoredValues?.has(c.value)) return false;
    return true;
  });

  // Sort by severity DESC, length DESC, start ASC
  filtered.sort((a, b) => {
    const sevDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    if (sevDiff !== 0) return sevDiff;
    const lenDiff = b.end - b.start - (a.end - a.start);
    if (lenDiff !== 0) return lenDiff;
    return a.start - b.start;
  });

  // Greedily pick non-overlapping findings
  const accepted: RawCandidate[] = [];
  for (const cand of filtered) {
    const overlaps = accepted.some(
      (existing) => !(cand.end <= existing.start || cand.start >= existing.end),
    );
    if (!overlaps) {
      accepted.push(cand);
    }
  }

  // Sort by document position ASC and assign deterministic placeholders
  accepted.sort((a, b) => a.start - b.start);

  const valueToPlaceholder = new Map<string, string>();
  let counter = 0;

  return accepted.map((item, idx) => {
    let placeholder = valueToPlaceholder.get(item.value);
    if (!placeholder) {
      counter += 1;
      placeholder = `[${PLACEHOLDER_PREFIX[item.type]}_${counter}]`;
      valueToPlaceholder.set(item.value, placeholder);
    }
    return {
      id: `f_${idx}_${item.start}_${item.type}`,
      type: item.type,
      severity: item.severity,
      start: item.start,
      end: item.end,
      value: item.value,
      reason: item.reason,
      placeholder,
      source: 'local',
    };
  });
}

export function detectorTypeLabel(type: DetectorType): string {
  const labels: Record<DetectorType, string> = {
    email: 'Email address',
    phone: 'Phone number',
    credit_card: 'Payment card',
    iban: 'IBAN bank account',
    pk_cnic: 'Pakistan CNIC',
    us_ssn: 'US SSN',
    ipv4: 'IPv4 address',
    api_key: 'API key / token',
    jwt: 'JWT token',
    pem_key: 'PEM private key',
    db_url: 'Database URI',
    password_phrase: 'Password',
    high_entropy_secret: 'High-entropy secret',
    contextual_pii: 'Contextual PII (Deep Check)',
  };
  return labels[type];
}
