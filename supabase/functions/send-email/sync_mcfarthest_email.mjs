// Copies supabase/templates/mcfarthest_magic_link.html into mcfarthest_email.ts,
// because Edge Functions bundle code, not loose HTML files.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const html = readFileSync(here('../../templates/mcfarthest_magic_link.html'), 'utf8');
const ts = readFileSync(here('./mcfarthest_email.ts'), 'utf8');
const next = ts.replace(/export const MCFARTHEST_HTML = .*;\n/s, `export const MCFARTHEST_HTML = ${JSON.stringify(html)};\n`);
writeFileSync(here('./mcfarthest_email.ts'), next);
console.log('mcfarthest_email.ts updated');
