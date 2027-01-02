/**
 * Deploy the already-built dist/ to a Firebase Hosting preview channel
 * on the STAGING project only. Never deploys the live channel.
 *
 * Usage: node scripts/deployHostingPreview.mjs <pr-number>
 *
 * Channel id is always `pr-<number>`. Project is always the `staging` alias
 * (`vailo-staging`). The live channel cannot be targeted with this command.
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const STAGING_ALIAS = 'staging';
const STAGING_PROJECT_ID = 'vailo-staging';
const CHANNEL_EXPIRES = '7d';

function fail(message) {
  console.error(`deployHostingPreview: ${message}`);
  process.exit(1);
}

function readStagingProjectId() {
  const rcPath = resolve(process.cwd(), '.firebaserc');
  let rc;
  try {
    rc = JSON.parse(readFileSync(rcPath, 'utf8'));
  } catch {
    fail('could not read .firebaserc');
  }
  const projectId = String(rc?.projects?.[STAGING_ALIAS] || '').trim();
  if (projectId !== STAGING_PROJECT_ID) {
    fail(
      `.firebaserc staging alias must be ${STAGING_PROJECT_ID} (got ${projectId || 'missing'})`,
    );
  }
  return projectId;
}

function parsePrNumber(raw) {
  const value = String(raw || '').trim();
  if (!/^[1-9][0-9]*$/.test(value)) {
    fail('usage: node scripts/deployHostingPreview.mjs <pr-number>');
  }
  return value;
}

function parseFirebaseJson(stdout, stderr) {
  const candidates = [stdout, stderr, `${stdout || ''}\n${stderr || ''}`];
  for (const raw of candidates) {
    const text = String(raw || '').trim();
    if (!text) continue;
    try {
      return JSON.parse(text);
    } catch {
      // firebase --json can mix log lines with the payload.
    }
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start === -1 || end <= start) continue;
    try {
      return JSON.parse(text.slice(start, end + 1));
    } catch {
      // Keep looking in the next stream.
    }
  }
  return null;
}

function extractPreview(result, channelId) {
  const sites = result && typeof result === 'object' ? result : {};
  const entries = Object.values(sites).filter((entry) => entry && typeof entry === 'object');
  const match =
    entries.find((entry) => String(entry.site || '') === STAGING_PROJECT_ID) || entries[0];
  const url = String(match?.url || '').trim();
  if (!url) {
    fail(`Firebase did not return a preview URL for channel ${channelId}`);
  }
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    fail(`Firebase returned an invalid preview URL: ${url}`);
  }
  const host = parsed.hostname.toLowerCase();
  const expectedPrefix = `${STAGING_PROJECT_ID}--${channelId}-`;
  if (
    parsed.protocol !== 'https:' ||
    !host.startsWith(expectedPrefix) ||
    !host.endsWith('.web.app')
  ) {
    fail(`refusing unexpected preview URL host: ${host}`);
  }
  if (host === `${STAGING_PROJECT_ID}.web.app` || host === `${STAGING_PROJECT_ID}.firebaseapp.com`) {
    fail('refusing live staging host');
  }
  return {
    url: parsed.origin,
    expireTime: String(match?.expireTime || '').trim(),
    site: String(match?.site || STAGING_PROJECT_ID),
  };
}

const prNumber = parsePrNumber(process.argv[2]);
const channelId = `pr-${prNumber}`;
if (channelId.toLowerCase() === 'live') {
  fail('refusing live channel');
}

readStagingProjectId();

const args = [
  'hosting:channel:deploy',
  channelId,
  '--expires',
  CHANNEL_EXPIRES,
  '--project',
  STAGING_ALIAS,
  '--json',
  '--non-interactive',
];

console.log(
  `deployHostingPreview: channel ${channelId} on project ${STAGING_PROJECT_ID} (expires ${CHANNEL_EXPIRES})`,
);

const deployed = spawnSync('firebase', args, {
  encoding: 'utf8',
  env: {
    ...process.env,
    CI: 'true',
    SKIP_FIREBASE_PREDEPLOY: '1',
  },
});

if (deployed.stderr) {
  process.stderr.write(deployed.stderr);
}
if (deployed.error) {
  fail(deployed.error.message);
}
if (deployed.status !== 0) {
  if (deployed.stdout) process.stderr.write(deployed.stdout);
  fail(`firebase hosting:channel:deploy exited ${deployed.status}`);
}

const payload = parseFirebaseJson(deployed.stdout, deployed.stderr);
if (!payload) {
  if (deployed.stdout) process.stderr.write(deployed.stdout);
  fail('could not parse firebase --json output');
}

if (payload.status && payload.status !== 'success') {
  fail(`firebase reported status ${payload.status}`);
}

const preview = extractPreview(payload.result, channelId);
const authSyncWarning = /Unable to add channel domain to Firebase Auth/i.test(
  `${deployed.stdout || ''}\n${deployed.stderr || ''}`,
);

console.log(`Preview URL: ${preview.url}`);
if (preview.expireTime) {
  console.log(`Expires: ${preview.expireTime}`);
}
if (authSyncWarning) {
  console.log(
    'Auth domain sync failed: Firebase Auth may reject sign-in on this preview host until the domain is authorized.',
  );
}

if (process.env.GITHUB_OUTPUT) {
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    [
      `url=${preview.url}`,
      `channel_id=${channelId}`,
      `expire_time=${preview.expireTime}`,
      `auth_sync_warning=${authSyncWarning ? 'true' : 'false'}`,
      '',
    ].join('\n'),
  );
}
