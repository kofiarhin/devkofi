// Converts Gmail API message payloads into inert plain text. HTML is reduced to
// text; scripts, styles, remote assets and attachments are never returned.

const decodeBase64Url = (data = '') => Buffer.from(data.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

const decodeEntities = (text) =>
  text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, code) => {
    if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? match;
    const point = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return Number.isFinite(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : '';
  });

const htmlToText = (html) =>
  decodeEntities(
    html
      .replace(/<(script|style|head|template|svg)[\s\S]*?<\/\1\s*>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)\s*>/gi, '\n')
      .replace(/<[^>]*>/g, '')
  );

const MAX_BODY_CHARS = 100000;

const cleanText = (text) =>
  text
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f​-‏‪-‮⁦-⁩]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_BODY_CHARS);

const findPart = (part, mimeType) => {
  if (!part) return null;
  if (part.mimeType === mimeType && part.body?.data && !part.filename) return part;
  for (const child of part.parts || []) {
    const found = findPart(child, mimeType);
    if (found) return found;
  }
  return null;
};

const countAttachments = (part) =>
  (part?.filename ? 1 : 0) + (part?.parts || []).reduce((sum, child) => sum + countAttachments(child), 0);

const extractBodyText = (payload) => {
  const plain = findPart(payload, 'text/plain');
  if (plain) return cleanText(decodeBase64Url(plain.body.data));
  const html = findPart(payload, 'text/html');
  if (html) return cleanText(htmlToText(decodeBase64Url(html.body.data)));
  return '';
};

const getHeader = (payload, name) =>
  (payload?.headers || []).find((header) => header.name.toLowerCase() === name.toLowerCase())?.value || '';

const ADDRESS_PATTERN = /[^\s<>,;"']+@[^\s<>,;"']+/g;

const extractAddresses = (value) => (String(value).match(ADDRESS_PATTERN) || []).map((a) => a.toLowerCase());

module.exports = { extractBodyText, getHeader, extractAddresses, countAttachments, htmlToText };
