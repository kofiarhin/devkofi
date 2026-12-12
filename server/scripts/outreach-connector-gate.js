// Invoked locally by the approved scheduler; not an HTTP route.
const { MongoClient } = require('mongoose').mongo;
const { permitConnectorDispatch, recordConnectorOutcome } = require('../services/outreach/outreachConnectorGate');

async function main() {
  const mode = process.argv[2];
  if (!['permit','settle'].includes(mode) || !process.env.MONGO_URI) throw new Error('invalid invocation');
  let raw = '';
  for await (const chunk of process.stdin) {
    raw += chunk;
    if (Buffer.byteLength(raw) > 8192) throw new Error('input too large');
  }
  const args = JSON.parse(raw);
  if (!args || typeof args.expectedDatabase !== 'string' || args.expectedDatabase.length > 64) {
    throw new Error('expected database missing');
  }
  const client = new MongoClient(process.env.MONGO_URI, { serverSelectionTimeoutMS:5000 });
  try {
    await client.connect();
    const options = {
      target:client.db(), legacy:client.db('devkofi_outreach'), expectedDatabase:args.expectedDatabase,
      input:args.action, outcome:args.outcome
    };
    const fn = mode === 'permit' ? permitConnectorDispatch : recordConnectorOutcome;
    const result = await fn(options);
    process.stdout.write(JSON.stringify(result)+'\n');
  } finally {
    await client.close();
  }
}
main().catch(() => { console.error('Outreach gate unavailable. Do not send or retry.'); process.exitCode=1; });
