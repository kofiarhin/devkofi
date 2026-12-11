const { createGmailApiReader, resolveGmailThreadReader, GmailUnavailableError } = require('../services/outreach/gmailThreadReader');
const { extractBodyText, htmlToText } = require('../services/outreach/gmailMessageText');

const b64 = (text) => Buffer.from(text).toString('base64url');

describe('Gmail API reader', () => {
  const config = { clientId: 'synthetic-id', clientSecret: 'synthetic-secret', refreshToken: 'synthetic-refresh' };

  it('requests one exact thread read-only with a refreshed token', async () => {
    const http = {
      post: jest.fn().mockResolvedValue({ data: { access_token: 'synthetic-access', expires_in: 3600 } }),
      get: jest.fn().mockResolvedValue({ data: { id: 'abc123def', messages: [] } }),
    };
    const reader = createGmailApiReader({ ...config, http });
    await reader.getThread('abc123def');
    await reader.getThread('abc123def');
    expect(http.post).toHaveBeenCalledTimes(1);
    expect(http.get).toHaveBeenCalledWith(
      'https://gmail.googleapis.com/gmail/v1/users/me/threads/abc123def',
      expect.objectContaining({ params: { format: 'full' }, headers: { Authorization: 'Bearer synthetic-access' } })
    );
  });

  it('returns null for a missing thread and a sanitized error otherwise', async () => {
    const http = {
      post: jest.fn().mockResolvedValue({ data: { access_token: 't', expires_in: 3600 } }),
      get: jest.fn()
        .mockRejectedValueOnce({ response: { status: 404 } })
        .mockRejectedValueOnce({ response: { status: 500, data: 'secret details' } }),
    };
    const reader = createGmailApiReader({ ...config, http });
    expect(await reader.getThread('missing1')).toBeNull();
    const error = await reader.getThread('broken1').catch((e) => e);
    expect(error).toBeInstanceOf(GmailUnavailableError);
    expect(error.message).not.toMatch(/secret/);
  });

  it('is disabled unless a complete identity is configured, and fixtures never load in production', () => {
    expect(resolveGmailThreadReader({})).toBeNull();
    expect(resolveGmailThreadReader({ OUTREACH_GMAIL_CLIENT_ID: 'x' })).toBeNull();
    expect(resolveGmailThreadReader({ NODE_ENV: 'production', OUTREACH_GMAIL_FIXTURE_FILE: '/tmp/x.json' })).toBeNull();
  });
});

describe('message text', () => {
  it('prefers text/plain and strips unsafe HTML otherwise', () => {
    expect(extractBodyText({ mimeType: 'text/plain', body: { data: b64('plain\r\nbody') } })).toBe('plain\nbody');
    const html = '<style>p{}</style><p>Hi&nbsp;there</p><iframe src="x"></iframe><a href="javascript:x">link</a>&#60;b&#62;';
    expect(htmlToText(html)).toBe('Hi there\nlink<b>');
    expect(extractBodyText({ mimeType: 'multipart/mixed', parts: [{ mimeType: 'text/html', body: { data: b64('<b>x</b><script>y</script>') } }] })).toBe('x');
  });
});
