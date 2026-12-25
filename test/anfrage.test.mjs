// Harmlose lokale Tests der Anfragefunktion: fetch ist ersetzt, es wird nichts versendet. Aufruf: node test/anfrage.test.mjs
import handler from '../api/anfrage.js';

const post = [];
globalThis.fetch = async (url, o) => { post.push(JSON.parse(o.body)); return { ok: true, json: async () => ({ id: 'lokal' }) }; };
Object.assign(process.env, { RESEND_API_KEY: 'test', CONTACT_TO: 'intern@example.com', CONTACT_FROM: 'absender@example.com' });
console.log = console.error = () => {};
const aus = s => process.stdout.write(s + '\n');

let fehler = 0;
const ok = (n, c) => { if (!c) fehler++; aus((c ? 'PASS ' : 'FAIL ') + n); };
const basis = { type: 'PKW-Stellplatz', name: 'Erika Test', phone: '0431 000000', email: 'erika@example.com', start: 'März', message: 'Zeile 1\nZeile 2', company_website: '', timestamp: Date.now() - 10000 };
async function sende(body) {
  let status = 0; post.length = 0;
  try { await handler({ method: 'POST', headers: {}, body }, { status(s) { status = s; return { json: () => {} }; } }); } catch { status = -1; }
  return { status, mails: [...post] };
}

let r = await sende(basis);
ok('gueltige Anfrage: 200 und zwei Mails', r.status === 200 && r.mails.length === 2);
ok('Zeilenumbruch bleibt in der internen Mail', r.mails[0]?.html.includes('Zeile 1<br>Zeile 2'));
r = await sende({ ...basis, name: '<b>N</b>', phone: '<i>P</i>', message: '<a href="https://example.com">M</a>', start: '<u>S</u>', email: 'a<s>@example.com' });
const h = r.mails[0]?.html || '';
ok('interne Mail: Eingaben werden als Text gezeigt, nicht als HTML', r.status === 200 && !/<b>N|<i>P|<a href="https:\/\/example\.com|<u>S|a<s>@/.test(h));
ok('Klartextmail bleibt unveraendert', r.mails[0]?.text.includes('<b>N</b>'));
for (const [feld, wert] of [['type', 5], ['company_website', 5], ['name', { a: 1 }], ['email', { a: 1 }]]) {
  r = await sende({ ...basis, [feld]: wert });
  ok(`falscher Datentyp in "${feld}": keine Ausnahme, keine unbeabsichtigte Mail`, r.status !== -1 && (feld === 'company_website' || (r.status === 400 && !r.mails.length)));
}
r = await sende({ ...basis, company_website: 'x' });
ok('Honeypot: still angenommen, keine Mail', r.status === 200 && !r.mails.length);
aus(fehler ? `${fehler} Fehler` : 'alles bestanden'); process.exit(fehler ? 1 : 0);
