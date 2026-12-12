const fs = require('fs');
const axios = require('axios');

// Server-only, read-only Gmail access by exact thread ID. The live adapter is
// enabled only when an approved gmail.readonly OAuth identity is configured;
// creating or provisioning that identity is a separate release prerequisite.

const GMAIL_API = 'https://gmail.googleapis.com/gmail/v1/users/me/threads';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

class GmailUnavailableError extends Error {
  constructor(message = 'Gmail could not be reached') {
    super(message);
    this.name = 'GmailUnavailableError';
    this.status = 502;
  }
}

const createGmailApiReader = ({ clientId, clientSecret, refreshToken, http = axios, timeoutMs = 8000 }) => {
  let cached = null;

  const getAccessToken = async () => {
    if (cached && cached.expiresAt > Date.now() + 30000) return cached.token;
    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    });
    const res = await http.post(TOKEN_URL, body.toString(), {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      timeout: timeoutMs,
    });
    cached = { token: res.data.access_token, expiresAt: Date.now() + (res.data.expires_in || 0) * 1000 };
    return cached.token;
  };

  return {
    async getThread(threadId) {
      try {
        const token = await getAccessToken();
        const res = await http.get(`${GMAIL_API}/${encodeURIComponent(threadId)}`, {
          params: { format: 'full' },
          headers: { Authorization: `Bearer ${token}` },
          timeout: timeoutMs,
        });
        return res.data;
      } catch (error) {
        if (error?.response?.status === 404) return null;
        // Deliberately drop provider error details: they may echo tokens or content.
        throw new GmailUnavailableError();
      }
    },
  };
};

// Synthetic fixture reader for local development and tests only.
const createFixtureReader = (filePath) => ({
  async getThread(threadId) {
    let threads;
    try {
      threads = JSON.parse(fs.readFileSync(filePath, 'utf8')).threads || {};
    } catch {
      throw new GmailUnavailableError('Gmail fixture could not be read');
    }
    const thread = threads[threadId];
    if (thread?.simulateError) throw new GmailUnavailableError();
    return thread || null;
  },
});

const resolveGmailThreadReader = (env = process.env) => {
  if (env.OUTREACH_GMAIL_FIXTURE_FILE && env.NODE_ENV !== 'production') {
    return createFixtureReader(env.OUTREACH_GMAIL_FIXTURE_FILE);
  }
  const { OUTREACH_GMAIL_CLIENT_ID, OUTREACH_GMAIL_CLIENT_SECRET, OUTREACH_GMAIL_REFRESH_TOKEN } = env;
  if (OUTREACH_GMAIL_CLIENT_ID && OUTREACH_GMAIL_CLIENT_SECRET && OUTREACH_GMAIL_REFRESH_TOKEN) {
    return createGmailApiReader({
      clientId: OUTREACH_GMAIL_CLIENT_ID,
      clientSecret: OUTREACH_GMAIL_CLIENT_SECRET,
      refreshToken: OUTREACH_GMAIL_REFRESH_TOKEN,
    });
  }
  return null;
};

module.exports = {
  GmailUnavailableError,
  createGmailApiReader,
  createFixtureReader,
  resolveGmailThreadReader,
};
