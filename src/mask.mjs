// Masks secrets in any text call-gauge prints or saves.
const PATTERNS = [
  /\bxai-[A-Za-z0-9]{20,}/g,
  /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{30,}/g,
  /\bxox[abposr]-[A-Za-z0-9-]{10,}/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g,
  /(Bearer\s+)[A-Za-z0-9._~+\/-]{16,}=*/gi,
];

export function mask(text) {
  let out = String(text);
  for (const re of PATTERNS) {
    out = out.replace(re, (m, p1) => (typeof p1 === 'string' && /bearer/i.test(p1) ? p1 + '****' : m.slice(0, 4) + '****'));
  }
  return out;
}

/** Real-looking xAI key: xai- followed by a long run with both letters and digits. Placeholders such as xai-your-key-here do not match. */
export const XAI_KEY = /\bxai-([A-Za-z0-9]{40,})\b/g;
export function looksLikeRealXaiKey(body) {
  return /[0-9]/.test(body) && /[A-Za-z]/.test(body) && !/^(x+|0+|your|example|placeholder|dummy|test|fake)/i.test(body);
}
