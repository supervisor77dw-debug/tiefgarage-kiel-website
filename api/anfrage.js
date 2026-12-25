import { createHash, randomUUID } from 'node:crypto';

const validateEmail = (email) => {
  const re = /^[\p{L}\p{N}.!#$%&'*+/=?^_`{|}~-]+@[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)+$/u;
  return re.test(email) && email.length <= 254;
};

const sanitizeString = (str, maxLen = 1000) => {
  if (typeof str !== 'string') return '';
  return str.trim().slice(0, maxLen);
};

// Mengenbegrenzung im Speicher: gilt je laufender Instanz und ersetzt keine Regel in der Vercel-Firewall.
const zaehler = new Map();
const zuViele = (schluessel, max, fensterMs) => {
  const jetzt = Date.now();
  if (zaehler.size > 5000) zaehler.clear();
  const zeiten = (zaehler.get(schluessel) || []).filter((t) => jetzt - t < fensterMs);
  zeiten.push(jetzt);
  zaehler.set(schluessel, zeiten);
  return zeiten.length > max;
};

const EIGENE_HOSTS = ['www.tiefgarage-kiel.de', 'tiefgarage-kiel.de'];
const fremdeHerkunft = (headers) => {
  if (!headers.origin) return false;
  try {
    const host = new URL(headers.origin).host;
    return !EIGENE_HOSTS.includes(host) && host !== headers.host;
  } catch {
    return true;
  }
};

// Zeitlimit und Idempotenzschlüssel: gleiche Mail binnen 24 Stunden wird von Resend nicht doppelt versendet.
const sendeMail = async (apiKey, mail, anlass = '') => {
  const body = JSON.stringify(mail);
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
      'Idempotency-Key': createHash('sha256').update(body + anlass).digest('hex'),
    },
    body,
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) return null;
  return (await res.json()).id || null;
};

const normalizeType = (typeStr) => {
  if (typeStr.includes('PKW')) return 'PKW';
  if (typeStr.includes('Motorrad')) return 'Motorrad';
  if (typeStr.includes('beides')) return 'PKW & Motorrad';
  return null;
};

const buildInternalEmail = (data) => {
  // Eingaben in der HTML-Fassung nur als Text zeigen (die Klartextfassung bleibt unverändert)
  const h = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, escapeHtml(v)]));
  const typeLabel = data.type;
  const text = `Neue Stellplatzanfrage über tiefgarage-kiel.de

Stellplatzart:
${typeLabel}

Name:
${data.name}

Telefon:
${data.phone}

E-Mail:
${data.email}

Gewünschter Mietbeginn:
${data.start || '(nicht angegeben)'}

Nachricht:
${data.message || '(keine Nachricht)'}

—

Quelle:
tiefgarage-kiel.de`;

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <style>
    body { font-family: Arial, sans-serif; color: #10243b; background: #f6f8fa; }
    .container { max-width: 600px; margin: 0 auto; background: #fff; padding: 30px; border-radius: 12px; box-shadow: 0 2px 8px rgba(0,0,0,0.1); }
    .header { border-bottom: 3px solid #8bc53f; padding-bottom: 20px; margin-bottom: 20px; }
    .header h1 { margin: 0 0 5px; color: #10243b; font-size: 20px; }
    .field { margin-bottom: 16px; }
    .field strong { color: #10243b; display: block; margin-bottom: 4px; }
    .field-value { color: #5d6b7a; }
    .footer { margin-top: 30px; padding-top: 20px; border-top: 1px solid #e5e9ee; font-size: 12px; color: #5d6b7a; }
    .green { color: #8bc53f; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>Neue Stellplatzanfrage</h1>
      <p class="green" style="margin:0; font-weight:bold;">tiefgarage-kiel.de</p>
    </div>
    <div class="field">
      <strong>Stellplatzart:</strong>
      <div class="field-value">${h.type}</div>
    </div>
    <div class="field">
      <strong>Name:</strong>
      <div class="field-value">${h.name}</div>
    </div>
    <div class="field">
      <strong>Telefon:</strong>
      <div class="field-value">${h.phone}</div>
    </div>
    <div class="field">
      <strong>E-Mail:</strong>
      <div class="field-value">${h.email}</div>
    </div>
    <div class="field">
      <strong>Gewünschter Mietbeginn:</strong>
      <div class="field-value">${h.start || '(nicht angegeben)'}</div>
    </div>
    <div class="field">
      <strong>Nachricht:</strong>
      <div class="field-value">${h.message ? h.message.replace(/\n/g, '<br>') : '(keine Nachricht)'}</div>
    </div>
    <div class="footer">
      <p>Diese E-Mail wurde automatisch generiert. Bitte antworten Sie direkt an ${h.email}.</p>
    </div>
  </div>
</body>
</html>`;

  return { text, html };
};

const escapeHtml = (value) => String(value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#039;');

const buildConfirmationEmail = (data) => {
  const text = `Vielen Dank für Ihre Anfrage zu einem Stellplatz in der Tiefgarage Kiel.

Wir haben Ihre Nachricht erhalten und melden uns kurzfristig zur aktuellen Verfügbarkeit des gewünschten Stellplatzes.

Ihre Anfrage
Stellplatzart: ${data.type}

Tiefgarage Kiel
Eckernförder Straße 85–87
24116 Kiel

PKW-Stellplatz: 108 € / Monat inkl. MwSt.
Motorrad: 59 € / Monat inkl. MwSt.
Zufahrtshöhe PKW: max. 1,90 m

Bei Rückfragen erreichen Sie uns unter anfrage@tiefgarage-kiel.de.
tiefgarage-kiel.de

Diese Nachricht wurde automatisch als Bestätigung Ihrer Stellplatzanfrage versendet.`;

  const html = `<!doctype html>
<html lang="de">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
</head>
<body style="margin:0;padding:0;background-color:#F3F5F7;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;background-color:#F3F5F7;">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background-color:#FFFFFF;">
          <tr>
            <td style="padding:30px 32px 20px 32px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td><img src="https://www.tiefgarage-kiel.de/assets/tiefgarage-kiel-signature.png" width="240" alt="Tiefgarage Kiel - Sicher! Zentral! Bequem!" style="display:block;border:0;outline:none;text-decoration:none;width:240px;max-width:100%;height:auto;"></td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:0 32px;"><div style="height:3px;line-height:3px;background-color:#72C72C;font-size:3px;">&nbsp;</div></td>
          </tr>
          <tr>
            <td style="padding:28px 32px 0 32px;font-family:Arial,Helvetica,sans-serif;color:#1F2933;">
              <h1 style="margin:0;font-size:26px;line-height:34px;font-weight:bold;color:#102F52;">Vielen Dank für Ihre Anfrage!</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px 0 32px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:25px;color:#1F2933;">
              <p style="margin:0 0 14px 0;">Vielen Dank für Ihre Anfrage zu einem Stellplatz in der Tiefgarage Kiel.</p>
              <p style="margin:0;">Wir haben Ihre Nachricht erhalten und melden uns kurzfristig zur aktuellen Verfügbarkeit des gewünschten Stellplatzes.</p>
            </td>
          </tr>
          <tr>
            <td style="padding:24px 32px 0 32px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border:1px solid #E2E6EA;background-color:#F9FAFB;">
                <tr>
                  <td style="padding:18px 20px 8px 20px;font-family:Arial,Helvetica,sans-serif;font-size:17px;line-height:23px;font-weight:bold;color:#102F52;">Ihre Anfrage</td>
                </tr>
                <tr>
                  <td style="padding:4px 20px 10px 20px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;">
                      <tr>
                        <td width="42%" style="padding:0 0 10px 0;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:22px;color:#66717D;">Stellplatzart</td>
                        <td style="padding:0 0 10px 16px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:22px;color:#1F2933;font-weight:bold;">${escapeHtml(data.type)}</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:26px 32px 0 32px;font-family:Arial,Helvetica,sans-serif;color:#1F2933;">
              <h2 style="margin:0 0 10px 0;font-size:18px;line-height:25px;font-weight:bold;color:#102F52;">Tiefgarage Kiel</h2>
              <p style="margin:0;font-size:15px;line-height:23px;color:#66717D;">Eckernförder Straße 85–87<br>24116 Kiel</p>
              <p style="margin:14px 0 0 0;font-size:15px;line-height:23px;color:#1F2933;"><strong>PKW-Stellplatz:</strong> 108 € / Monat inkl. MwSt.<br><strong>Motorrad:</strong> 59 € / Monat inkl. MwSt.<br><strong>Zufahrtshöhe PKW:</strong> max. 1,90 m</p>
            </td>
          </tr>
          <tr>
            <td style="padding:26px 32px 30px 32px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:23px;color:#1F2933;">
              <p style="margin:0 0 8px 0;">Bei Rückfragen erreichen Sie uns unter</p>
              <p style="margin:0 0 8px 0;"><a href="mailto:anfrage@tiefgarage-kiel.de" style="color:#102F52;font-weight:bold;text-decoration:underline;">anfrage@tiefgarage-kiel.de</a></p>
              <p style="margin:0;"><a href="https://www.tiefgarage-kiel.de" style="color:#102F52;font-weight:bold;text-decoration:underline;">tiefgarage-kiel.de</a></p>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px 22px 32px;border-top:1px solid #E2E6EA;font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:16px;color:#66717D;">
              <strong style="color:#102F52;">Tiefgarage Kiel</strong><br>
              Eckernförder Straße 85–87 · 24116 Kiel<br>
              <a href="https://www.tiefgarage-kiel.de" style="color:#66717D;text-decoration:underline;">tiefgarage-kiel.de</a><br><br>
              Diese Nachricht wurde automatisch als Bestätigung Ihrer Stellplatzanfrage versendet.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { text, html };
};

export default async (req, res) => {
  const requestId = randomUUID();
  // Nur technische Zustände protokollieren, keine Eingaben oder Gerätedaten
  const diagnostics = {
    requestId,
    validationPassed: false,
    internalAttempted: false,
    internalSuccess: false,
    confirmationAttempted: false,
    confirmationSuccess: false,
    httpStatus: null,
    technicalException: null,
  };
  const log = (stage) => {
    console.log(`[anfrage:${requestId}] ${stage}`);
  };
  const logError = (stage, type) => {
    console.error(`[anfrage:${requestId}] error stage=${stage} type=${type}`);
  };
  const respond = (status, payload) => {
    diagnostics.httpStatus = status;
    console.log(`[anfrage:${requestId}] diagnostic ${JSON.stringify(diagnostics)}`);
    return res.status(status).json(payload);
  };
  const ablehnen = (status, grund, error) => {
    logError('validation', grund);
    return respond(status, { ok: false, error, requestId });
  };

  log('request_received');

  if (req.method !== 'POST') {
    logError('request', 'method_not_post');
    return respond(405, { ok: false, error: 'Method not allowed', requestId });
  }

  if (fremdeHerkunft(req.headers)) return ablehnen(403, 'origin', 'Anfrage nicht zulässig');
  if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
    return ablehnen(415, 'content_type', 'Anfrage nicht zulässig');
  }

  const apiKey = process.env.RESEND_API_KEY;
  const contactTo = process.env.CONTACT_TO;
  const contactFrom = process.env.CONTACT_FROM;

  if (!apiKey || !contactTo || !contactFrom) {
    logError('environment', 'missing_configuration');
    return respond(500, { ok: false, error: 'Konfiguration nicht vollständig. Bitte später erneut versuchen.', requestId });
  }

  const { type, name, phone, email, start, message, company_website, privacy, dauer } = req.body || {};

  // Honeypot
  if (sanitizeString(company_website)) {
    logError('spam_check', 'honeypot');
    return respond(200, { ok: true, message: 'Anfrage erhalten', requestId });
  }

  // Verweildauer misst der Browser selbst, damit eine falsch gehende Geräteuhr nicht stört
  if (typeof dauer !== 'number' || !(dauer >= 2000)) {
    return ablehnen(400, 'timing', 'Bitte laden Sie die Seite neu und warten Sie vor dem Absenden einen Moment.');
  }
  if (privacy !== true) return ablehnen(400, 'consent', 'Bitte bestätigen Sie den Datenschutzhinweis.');
  if (!name || !email || !type) return ablehnen(400, 'required_fields_missing', 'Erforderliche Felder fehlen');

  const emailData = {
    type: normalizeType(sanitizeString(type, 100)),
    name: sanitizeString(name, 100),
    phone: sanitizeString(phone, 50) || '(nicht angegeben)',
    email: sanitizeString(email, 255),
    start: sanitizeString(start, 100),
    message: sanitizeString(message, 3000),
  };
  if (!emailData.name || !validateEmail(emailData.email) || !emailData.type) {
    return ablehnen(400, 'invalid_input', 'Bitte prüfen Sie Stellplatzart, Name und E-Mail-Adresse.');
  }

  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unbekannt';
  if (zuViele(`ip:${ip}`, 5, 10 * 60 * 1000) || zuViele(`an:${emailData.email.toLowerCase()}`, 3, 60 * 60 * 1000)) {
    return ablehnen(429, 'rate_limit', 'Zu viele Anfragen. Bitte versuchen Sie es später erneut oder schreiben Sie an anfrage@tiefgarage-kiel.de.');
  }

  diagnostics.validationPassed = true;
  log('validation_ok');

  const internal = buildInternalEmail(emailData);
  const confirmation = buildConfirmationEmail(emailData);
  const unklar = 'Der Versand konnte nicht bestätigt werden. Bitte schreiben Sie uns an anfrage@tiefgarage-kiel.de.';

  try {
    diagnostics.internalAttempted = true;
    const id = await sendeMail(apiKey, {
      from: contactFrom,
      to: contactTo,
      reply_to: emailData.email,
      subject: `Neue Stellplatzanfrage – ${emailData.type}`,
      text: internal.text,
      html: internal.html,
    });
    if (!id) {
      logError('resend_internal', 'request_failed');
      return respond(502, { ok: false, error: unklar, requestId });
    }
    diagnostics.internalSuccess = true;
  } catch (error) {
    diagnostics.technicalException = error?.name || 'unknown_error';
    logError('resend_internal', 'unexpected_error');
    return respond(502, { ok: false, error: unklar, requestId });
  }

  // Ab hier ist die Anfrage angekommen: ein Fehler der Bestätigung ist kein Fehler der Anfrage
  try {
    diagnostics.confirmationAttempted = true;
    diagnostics.confirmationSuccess = Boolean(await sendeMail(apiKey, {
      from: contactFrom,
      to: emailData.email,
      reply_to: 'anfrage@tiefgarage-kiel.de',
      subject: 'Ihre Stellplatzanfrage – Tiefgarage Kiel',
      text: confirmation.text,
      html: confirmation.html,
    }, internal.text));
    if (!diagnostics.confirmationSuccess) logError('resend_confirmation', 'request_failed');
  } catch (error) {
    diagnostics.technicalException = error?.name || 'unknown_error';
    logError('resend_confirmation', 'unexpected_error');
  }

  return respond(200, { ok: true, internalSent: true, confirmationSent: diagnostics.confirmationSuccess, requestId });
};
