// Normalization for stable company identity, known domains/aliases and business mailboxes.
const EMAIL_PATTERN = /^[^\s@]+@([a-z0-9-]+(\.[a-z0-9-]+)+)$/;
const DOMAIN_PATTERN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const COMPANY_NUMBER_PATTERN = /^[A-Z0-9]{6,10}$/;
const LEGAL_SUFFIXES = new Set(['ltd', 'limited', 'plc', 'llp', 'llc', 'inc', 'co', 'company', 'uk', 'group']);

const normalizeMailbox = (value) => {
  const mailbox = String(value ?? '').trim().toLowerCase();
  return EMAIL_PATTERN.test(mailbox) ? mailbox : null;
};

const mailboxDomain = (mailbox) => {
  const match = EMAIL_PATTERN.exec(String(mailbox ?? ''));
  return match ? match[1] : null;
};

const normalizeDomain = (value) => {
  let domain = String(value ?? '').trim().toLowerCase();
  domain = domain.replace(/^[a-z]+:\/\//, '').split(/[/?#]/)[0].split(':')[0];
  domain = domain.replace(/^www\./, '').replace(/\.$/, '');
  return DOMAIN_PATTERN.test(domain) ? domain : null;
};

const normalizeAlias = (value) => {
  const tokens = String(value ?? '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  while (tokens.length > 1 && LEGAL_SUFFIXES.has(tokens[tokens.length - 1])) tokens.pop();
  const alias = tokens.join(' ');
  return alias.length >= 2 ? alias : null;
};

const normalizeCompanyNumber = (value) => {
  const number = String(value ?? '').replace(/\s+/g, '').toUpperCase();
  return COMPANY_NUMBER_PATTERN.test(number) ? number : null;
};

const unique = (values) => [...new Set(values.filter(Boolean))];

// Every identity marker a company or discovery candidate is known by.
const toIdentity = ({ companyId, name, companyNumber, domains = [], aliases = [], mailboxes = [] }) => {
  const normalizedMailboxes = unique(mailboxes.map(normalizeMailbox));
  return {
    companyId: companyId || null,
    companyNumber: normalizeCompanyNumber(companyNumber),
    domains: unique([...domains.map(normalizeDomain), ...normalizedMailboxes.map(mailboxDomain)]),
    aliases: unique([name, ...aliases].map(normalizeAlias)),
    mailboxes: normalizedMailboxes,
  };
};

const companyToIdentity = (company) =>
  toIdentity({
    companyId: company._id,
    name: company.name,
    companyNumber: company.companyNumber,
    domains: company.domains || [],
    aliases: company.aliases || [],
    mailboxes: company.contact?.mailbox ? [company.contact.mailbox] : [],
  });

module.exports = {
  normalizeMailbox,
  mailboxDomain,
  normalizeDomain,
  normalizeAlias,
  normalizeCompanyNumber,
  toIdentity,
  companyToIdentity,
};
