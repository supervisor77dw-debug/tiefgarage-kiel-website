// Harmlose lokale Tests der Anfragefunktion: fetch ist ersetzt, es wird nichts versendet. Aufruf: node test/anfrage.test.mjs
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import handler from '../api/anfrage.js';

const post = []; let werfen = 0; const logs = [];
globalThis.fetch = async (url, o) => {
  post.push({ ...JSON.parse(o.body), kopf: o.headers, signal: o.signal });
  if (post.length === werfen) throw new Error('lokal');
  return { ok: true, json: async () => ({ id: 'lokal' }) };
};
Object.assign(process.env, { RESEND_API_KEY: 'test', CONTACT_TO: 'intern@example.com', CONTACT_FROM: 'absender@example.com' });
console.log = console.error = (...a) => logs.push(a.join(' '));
const aus = s => process.stdout.write(s + '\n');

let fehler = 0, nr = 0;
const ok = (n, c) => { if (!c) fehler++; aus((c ? 'PASS ' : 'FAIL ') + n); };
const basis = () => ({ type: 'PKW-Stellplatz', name: 'Erika Test', phone: '0431 000000', email: `erika${++nr}@example.com`, start: 'März', message: 'Zeile 1\nZeile 2', company_website: '', privacy: true, dauer: 9000, timestamp: Date.now() - 10000 });
async function sende(body = {}, { headers = {}, wirf = 0 } = {}) {
  let status = 0, json = {}; post.length = 0; werfen = wirf;
  const voll = { ...basis(), ...body };
  const h = { 'content-type': 'application/json', 'x-forwarded-for': `192.0.2.${nr % 250}`, host: 'www.tiefgarage-kiel.de', ...headers };
  try { await handler({ method: 'POST', headers: h, body: voll }, { status(s) { status = s; return { json: j => { json = j; } }; } }); } catch { status = -1; }
  return { status, json, mails: [...post] };
}

let r = await sende();
ok('gueltige Anfrage: 200, zwei Mails, Bestaetigung gemeldet', r.status === 200 && r.mails.length === 2 && r.json.confirmationSent === true);
ok('Zeilenumbruch bleibt in der internen Mail', r.mails[0]?.html.includes('Zeile 1<br>Zeile 2'));
ok('Zeitlimit und Idempotenzschluessel bei beiden Versandaufrufen', r.mails.length === 2 && r.mails.every(m => m.signal && m.kopf['Idempotency-Key']));
r = await sende({ name: '<b>N</b> https://example.org', start: 'https://example.org/s', message: 'https://example.org/m' });
const b = r.mails[1] || { text: '', html: '' };
ok('Bestaetigung an Drittadresse enthaelt keinen frei eingegebenen Text', r.mails.length === 2 && !/example\.org|<b>N/.test(b.text + b.html));
ok('interne Mail: Eingaben als Text, nicht als HTML', r.mails.length === 2 && !r.mails[0].html.includes('<b>N</b>'));
for (const [n, body] of [['ohne Zustimmung', { privacy: false }], ['ohne Zeitangabe', { dauer: undefined, timestamp: undefined }], ['zu schnell', { dauer: 100, timestamp: Date.now() }],
  ['E-Mail mit Komma', { email: 'a,b@example.com' }], ['E-Mail mit Klammer', { email: 'x<y@example.com>' }], ['falscher Datentyp', { type: 5 }]]) {
  r = await sende(body); ok(`${n}: 400, keine Mail`, r.status === 400 && !r.mails.length);
}
r = await sende({ company_website: 'x' });
ok('Honeypot: still angenommen, keine Mail', r.status === 200 && !r.mails.length);
r = await sende({ timestamp: Date.now() + 60000 });
ok('vorgehende Geraeteuhr blockiert nicht', r.status === 200);
r = await sende({}, { headers: { origin: 'https://fremd.example' } });
ok('fremde Herkunft: 403, keine Mail', r.status === 403 && !r.mails.length);
r = await sende({}, { headers: { origin: 'https://www.tiefgarage-kiel.de' } });
ok('eigene Herkunft: 200', r.status === 200);
r = await sende({}, { headers: { 'content-type': 'text/plain' } });
ok('anderer Inhaltstyp: 415, keine Mail', r.status === 415 && !r.mails.length);
const st = []; for (let i = 0; i < 7; i++) st.push((await sende({}, { headers: { 'x-forwarded-for': '198.51.100.1' } })).status);
ok('Mengenbegrenzung je Anschluss: nach 5 Anfragen 429', st.join() === '200,200,200,200,200,429,429');
const se = []; for (let i = 0; i < 4; i++) se.push((await sende({ email: 'ziel@example.com' })).status);
ok('Mengenbegrenzung je Empfaenger: nach 3 Anfragen 429', se.join() === '200,200,200,429');
r = await sende({}, { wirf: 2 });
ok('Bestaetigung scheitert: 200, Anfrage angekommen, Bestaetigung nicht', r.status === 200 && r.json.internalSent === true && r.json.confirmationSent === false);
r = await sende({}, { wirf: 1 });
ok('interner Versand scheitert: kein Erfolg, keine Bestaetigung', r.status >= 500 && r.json.ok === false && r.mails.length === 1);
logs.length = 0;
await sende({ timestamp: 'x'.repeat(500) }, { headers: { 'user-agent': 'GERAET-TEST' } });
ok('Protokoll ohne User-Agent und ungepruefte Eingaben', !/GERAET-TEST|xxxxx|erika/.test(logs.join('\n')));

const schluessel = async message => (await sende({ email: 'neu@example.com', message })).mails[1]?.kopf['Idempotency-Key'];
const [k1, k2] = [await schluessel('erste'), await schluessel('zweite')];
ok('neue Anfrage derselben Adresse bekommt eine neue Bestaetigung', k1 && k2 && k1 !== k2);
const seite = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
ok('Seite laedt kein Analytics', !/googletagmanager|gtag\(/.test(seite));
ok('Seite prueft Pflichtfelder vor dem Senden und sendet Zustimmung und Dauer', /checkValidity\(\)/.test(seite) && /privacy: /.test(seite) && /dauer: /.test(seite));
const wurzel = new URL('..', import.meta.url);
const git = (...a) => { try { return execFileSync('git', a, { cwd: wurzel, encoding: 'utf8' }).split('\n').filter(Boolean); } catch { return []; } };
const ignoriert = pfade => git('-c', 'core.excludesFile=.vercelignore', 'check-ignore', '--no-index', ...pfade);
const probe = ['intern.txt', 'notiz.json', 'kunden.csv', 'alt.bak', 'docs/x.md'];
ok('neue fremde Dateien werden nicht ausgeliefert', ignoriert(probe).length === probe.length);
const bleibt = git('ls-files').filter(f => /^(index\.html|robots\.txt|sitemap\.xml|package\.json|vercel\.json|api\/|assets\/)/.test(f));
ok('Seite, Bilder, Funktion und Konfiguration bleiben dabei', bleibt.length > 8 && !ignoriert(bleibt).length);
aus(fehler ? `${fehler} Fehler` : 'alles bestanden'); process.exit(fehler ? 1 : 0);
