/* SPDX-License-Identifier: AGPL-3.0-only */
export const INCIDENT_NUMBER_RE = /\bINC\d{7}\b/i;
export const REQUEST_NUMBER_RE = /\bREQ\d{7}\b/i;

export type InboundEmailAction =
  | 'create_incident'
  | 'update_incident'
  | 'create_request'
  | 'update_request'
  | 'ignore';

export type InboundEmailRuleMatchInput = {
  match_from_contains: string | null;
  match_from_regex: string | null;
  match_subject_contains: string | null;
  match_subject_regex: string | null;
  match_body_contains: string | null;
  match_has_ticket_ref: boolean;
  match_in_reply_to_known: boolean;
};

export type InboundMessageMatchInput = {
  from_address: string;
  subject: string;
  body_text: string | null;
  body_html: string | null;
};

const OPEN_INCIDENT_STATUSES = new Set(['new', 'assigned', 'in_progress', 'pending']);
const OPEN_REQUEST_STATUSES = new Set(['submitted', 'pending_approval', 'approved', 'in_progress']);
const CLOSED_REQUEST_STATUSES = new Set(['fulfilled', 'cancelled', 'rejected']);

const MAX_REGEX_PATTERN_LENGTH = 256;
const MAX_REGEX_INPUT_LENGTH = 4096;

/**
 * Reject obviously unsafe/catastrophic-backtracking regex patterns (ReDoS protection):
 * - overly long patterns
 * - nested quantifiers such as `(a+)+`, `(.*)*`, `([a-z]+){2,}`
 * - backreferences (`\1`, `\2`, ...) which can trigger exponential backtracking
 */
export function isSafeRegexPattern(pattern: string): boolean {
  if (!pattern || pattern.length > MAX_REGEX_PATTERN_LENGTH) return false;
  // Backreferences
  if (/\\[1-9]/.test(pattern)) return false;
  // Nested quantifiers inside a quantified group: e.g. (a+)+, (a*)*, (a{1,5})+, ([a-z]+)*
  if (/\((?:[^()\\]|\\.)*[+*?}\]]\s*\)\s*(?:[+*?]|\{\d)/.test(pattern)) return false;
  // Overlapping adjacent wildcards like .*.* or .+.+
  if (/\.\*\s*\.\*|\.\+\s*\.\+/.test(pattern)) return false;
  return true;
}

function safeRegex(pattern: string): RegExp | null {
  if (!isSafeRegexPattern(pattern)) return null;
  try {
    return new RegExp(pattern, 'i');
  } catch {
    return null;
  }
}

export function extractIncidentNumber(text: string): string | null {
  const m = text.match(INCIDENT_NUMBER_RE);
  return m ? m[0].toUpperCase() : null;
}

export function extractRequestNumber(text: string): string | null {
  const m = text.match(REQUEST_NUMBER_RE);
  return m ? m[0].toUpperCase() : null;
}

export function isIncidentOpen(status: string): boolean {
  return OPEN_INCIDENT_STATUSES.has(status);
}

export function isRequestOpen(status: string): boolean {
  return OPEN_REQUEST_STATUSES.has(status);
}

export function isRequestClosed(status: string): boolean {
  return CLOSED_REQUEST_STATUSES.has(status);
}

export function parseReferenceIds(...parts: Array<string | string[] | null | undefined>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    const values = Array.isArray(part) ? part : part ? [part] : [];
    for (const value of values) {
      for (const token of String(value).split(/\s+/)) {
        const id = token.trim();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        out.push(id);
      }
    }
  }
  return out;
}

const QUOTE_BREAK_RE = /^(On .+ wrote:|-----Original Message-----|_{5,}|From:\s.+|Gesendet:|Von:\s.+|De\s*:\s.+|Da:\s.+)$/i;

export function stripQuotedReply(text: string | null | undefined): string {
  if (!text) return '';
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const kept: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('>')) continue;
    if (QUOTE_BREAK_RE.test(trimmed) && kept.some((item) => item.trim())) break;
    kept.push(line);
  }
  return kept.join('\n').trim();
}

export function isAutomatedInboundMail(input: {
  from_address: string;
  subject: string;
  headers?: Record<string, string> | null;
}): boolean {
  const from = input.from_address.toLowerCase();
  if (/\b(mailer-daemon|postmaster)@/.test(from) || from.includes('mailer-daemon')) return true;
  const headers = input.headers || {};
  const autoSubmitted = String(headers.auto_submitted || headers['auto-submitted'] || '').trim().toLowerCase();
  if (autoSubmitted && autoSubmitted !== 'no') return true;
  const precedence = String(headers.precedence || '').trim().toLowerCase();
  if (precedence === 'bulk' || precedence === 'junk' || precedence === 'list') return true;
  const autoReply = String(headers.x_autoreply || headers['x-autoreply'] || headers['x-auto-reply'] || '').trim().toLowerCase();
  if (autoReply && autoReply !== 'no' && autoReply !== 'false') return true;
  return false;
}

export function ruleMatches(
  rule: InboundEmailRuleMatchInput,
  msg: InboundMessageMatchInput,
  ctx: { hasTicketRef: boolean; inReplyKnown: boolean },
): boolean {
  const checks: boolean[] = [];

  if (rule.match_from_contains) {
    checks.push(msg.from_address.toLowerCase().includes(rule.match_from_contains.toLowerCase()));
  }
  if (rule.match_from_regex) {
    const re = safeRegex(rule.match_from_regex);
    checks.push(Boolean(re && re.test(msg.from_address.slice(0, MAX_REGEX_INPUT_LENGTH))));
  }
  if (rule.match_subject_contains) {
    checks.push(msg.subject.toLowerCase().includes(rule.match_subject_contains.toLowerCase()));
  }
  if (rule.match_subject_regex) {
    const re = safeRegex(rule.match_subject_regex);
    checks.push(Boolean(re && re.test(msg.subject.slice(0, MAX_REGEX_INPUT_LENGTH))));
  }
  if (rule.match_body_contains) {
    const body = `${msg.body_text || ''}\n${msg.body_html || ''}`.toLowerCase();
    checks.push(body.includes(rule.match_body_contains.toLowerCase()));
  }
  if (rule.match_has_ticket_ref) {
    checks.push(ctx.hasTicketRef);
  }
  if (rule.match_in_reply_to_known) {
    checks.push(ctx.inReplyKnown);
  }

  // A rule with no match criteria matches everything (catch-all).
  if (checks.length === 0) return true;
  return checks.every(Boolean);
}
