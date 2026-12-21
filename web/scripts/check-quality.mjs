#!/usr/bin/env node
/**
 * Long-term web quality guardrail (run via `npm run check:quality`).
 *
 * Enforces:
 * 1. 100% EN/FR translation key parity (no missing keys in fr.ts).
 * 2. Zero banned Franglais, literal mistranslations, dev-URL leaks, or tutoiement drift in translations.
 * 3. Zero native browser alert()/confirm()/prompt() dialogs in app/components/lib.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, '..');

let failures = 0;

function fail(message) {
  console.error(`FAIL: ${message}`);
  failures += 1;
}

function extractTranslationKeys(filePath) {
  const src = fs.readFileSync(filePath, 'utf8');
  const keys = new Set();
  const re = /^\s*'([^']+)'\s*:/gm;
  let m;
  while ((m = re.exec(src)) !== null) {
    keys.add(m[1]);
  }
  return { src, keys };
}

// 1. Translation parity check (EN -> FR)
const enPath = path.join(WEB_ROOT, 'lib/translations/en.ts');
const frPath = path.join(WEB_ROOT, 'lib/translations/fr.ts');
const en = extractTranslationKeys(enPath);
const fr = extractTranslationKeys(frPath);

const missingInFr = [...en.keys].filter((k) => !fr.keys.has(k));
const extraInFr = [...fr.keys].filter((k) => !en.keys.has(k));
if (missingInFr.length > 0) {
  fail(`${missingInFr.length} EN key(s) missing in fr.ts: ${missingInFr.slice(0, 10).join(', ')}`);
}
if (extraInFr.length > 0) {
  fail(`${extraInFr.length} orphan key(s) in fr.ts not present in en.ts: ${extraInFr.slice(0, 10).join(', ')}`);
}

// 2. Banned copy patterns in translations
function checkBannedCopy(filePath, label, rules) {
  const lines = fs.readFileSync(filePath, 'utf8').split('\n');
  lines.forEach((line, idx) => {
    // Only inspect translation value part (after the first `':` on a key line, or continuation string lines)
    const valuePart = line.includes("':") ? line.slice(line.indexOf("':") + 2) : line;
    if (!valuePart.includes("'") && !valuePart.includes('"')) return;
    for (const { pattern, reason } of rules) {
      if (pattern.test(valuePart)) {
        fail(`${label}:${idx + 1} — ${reason}: ${line.trim()}`);
      }
    }
  });
}

checkBannedCopy(frPath, 'lib/translations/fr.ts', [
  { pattern: /\bslips?\b/i, reason: 'Avoid Franglais "slip" (use "ticket" or "pronostic")' },
  { pattern: /\bjambes?\b/i, reason: 'Avoid literal "jambe(s)" (use "sélection(s)")' },
  { pattern: /\bshortlister\b/i, reason: 'Avoid Franglais "shortlister" (use "sélectionner")' },
  { pattern: /\bfree picks?\b/i, reason: 'Avoid English "free pick(s)" (use "pronostic(s) gratuit(s)")' },
  { pattern: /\baccumulators?\b/i, reason: 'Avoid English "accumulator(s)" (use "combiné(s)")' },
  { pattern: /\bnon-void\b|\bvoid\b/i, reason: 'Avoid English "void" (use "annulé(e)")' },
  { pattern: /\b2-folds?\b/i, reason: 'Avoid English "2-fold" (use "combiné de 2 matchs")' },
  { pattern: /\bdesks?\b/i, reason: 'Avoid Franglais "desk" (use "équipe")' },
  { pattern: /transactions wallet/i, reason: 'Avoid internal backend jargon "transactions wallet"' },
  { pattern: /(?<![\p{L}])(tu|toi|ton|ta|tes|te revoir)(?![\p{L}])/iu, reason: 'Keep consistent formal vous in French copy' },
  { pattern: /Lowest, Low|High Odds/i, reason: 'Translate English odds band labels into French' },
  { pattern: /\bin-app\b/i, reason: 'Avoid Franglais "in-app" (use "dans l’application")' },
  { pattern: /\blisting\b/i, reason: 'Avoid English "listing" (use "pronostic")' },
  { pattern: /\ball-time\b/i, reason: 'Avoid English "all-time" (use "général" or "historique complet")' },
  { pattern: /\bon-chain\b/i, reason: 'Avoid developer jargon "on-chain" in user copy' },
  { pattern: /\bvalue bets?\b/i, reason: 'Avoid English "value bets" (use "cotes de valeur")' },
  { pattern: /localhost:|127\.0\.0\.1/i, reason: 'Never expose localhost/127.0.0.1 in user-facing copy' },
]);

checkBannedCopy(enPath, 'lib/translations/en.ts', [
  { pattern: /\bon-chain\b/i, reason: 'Avoid developer jargon "on-chain" in user copy' },
  { pattern: /\bops queue\b/i, reason: 'Avoid internal slang "ops queue" in UI copy' },
  { pattern: /\bodd bands?\b/i, reason: 'Use "odds bands" (plural) in English copy' },
  { pattern: /refund-protected paid picks refund/i, reason: 'Avoid repeating "refund" in SEO copy' },
  { pattern: /\b(the|a|an|is|to|of|for) \1\b/i, reason: 'Remove duplicated word' },
  { pattern: /localhost:|127\.0\.0\.1/i, reason: 'Never expose localhost/127.0.0.1 in user-facing copy' },
]);

// 3. No native browser alert() / confirm() / prompt() calls & no banned internal UI labels
const SCAN_DIRS = ['app', 'components', 'lib'].map((d) => path.join(WEB_ROOT, d));
const NATIVE_DIALOG_RE = /\b(?:window\.)?(?:alert|confirm|prompt)\s*\(/;
const BANNED_UI_PATTERNS = [
  { pattern: /\bops queue\b/i, reason: 'Use "Action required" instead of "Ops queue"' },
  { pattern: /Content & Growth/i, reason: 'Use "Data, Content & System" to match the Admin sidebar' },
  { pattern: /\bon-chain\b/i, reason: 'Avoid developer jargon "on-chain" in UI labels' },
  { pattern: /\bcommand center\b/i, reason: 'Avoid awkward "Command center" wording in UI labels' },
];

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.next') continue;
      walk(full, out);
    } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

for (const dir of SCAN_DIRS) {
  for (const file of walk(dir)) {
    const rel = path.relative(WEB_ROOT, file);
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, idx) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
      if (rel !== 'components/feedback/AppFeedback.tsx' && NATIVE_DIALOG_RE.test(line)) {
        fail(`${rel}:${idx + 1} — Use useAppFeedback() instead of native alert/confirm/prompt: ${trimmed}`);
      }
      for (const { pattern, reason } of BANNED_UI_PATTERNS) {
        if (pattern.test(line)) {
          fail(`${rel}:${idx + 1} — ${reason}: ${trimmed}`);
        }
      }
      if (rel === 'lib/admin-nav.ts' && /'Command'/.test(line)) {
        fail(`${rel}:${idx + 1} — Use 'Overview' instead of 'Command' in Admin sidebar groups: ${trimmed}`);
      }
    });
  }
}

if (failures > 0) {
  console.error(`\nQuality check failed with ${failures} issue(s).`);
  process.exit(1);
}

console.log(
  `Quality check passed: ${en.keys.size} EN/FR keys in 100% parity, 0 banned copy issues, 0 native alert/confirm/prompt calls.`
);
