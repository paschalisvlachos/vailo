/**
 * Create or update the single staging-preview comment on a pull request.
 *
 * Required env:
 *   GITHUB_TOKEN, GITHUB_REPOSITORY, PR_NUMBER, PREVIEW_URL
 * Optional:
 *   CHANNEL_ID, EXPIRE_TIME, AUTH_SYNC_WARNING, COMMIT_SHA
 */
const MARKER = '<!-- vailo-staging-preview -->';

function fail(message) {
  console.error(`commentPreviewUrl: ${message}`);
  process.exit(1);
}

function required(name) {
  const value = String(process.env[name] || '').trim();
  if (!value) fail(`missing ${name}`);
  return value;
}

const token = required('GITHUB_TOKEN');
const repository = required('GITHUB_REPOSITORY');
const prNumber = required('PR_NUMBER');
const previewUrl = required('PREVIEW_URL');
const channelId = String(process.env.CHANNEL_ID || `pr-${prNumber}`).trim();
const expireTime = String(process.env.EXPIRE_TIME || '').trim();
const commitSha = String(process.env.COMMIT_SHA || '').trim();
const authSyncWarning = String(process.env.AUTH_SYNC_WARNING || '').trim() === 'true';

if (!/^[1-9][0-9]*$/.test(prNumber)) fail('PR_NUMBER must be a positive integer');
if (!/^[^/]+\/[^/]+$/.test(repository)) fail('GITHUB_REPOSITORY must be owner/repo');

let parsedUrl;
try {
  parsedUrl = new URL(previewUrl);
} catch {
  fail('PREVIEW_URL is not a valid URL');
}
if (parsedUrl.protocol !== 'https:' || !parsedUrl.hostname.endsWith('.web.app')) {
  fail('PREVIEW_URL must be an https Firebase Hosting URL');
}
if (
  parsedUrl.hostname === 'vailo-staging.web.app' ||
  parsedUrl.hostname === 'vailo-staging.firebaseapp.com'
) {
  fail('refusing to comment the live staging URL');
}

const expireLine = expireTime
  ? `This channel expires at **${expireTime}** (7 days from the latest deploy).`
  : 'This channel expires 7 days after the latest deploy.';
const shaLine = commitSha ? `\nCommit: \`${commitSha.slice(0, 7)}\`` : '';
const authLine = authSyncWarning
  ? '\n\nFirebase could not add this preview host to Auth authorized domains. Email/password sign-in may fail until Paschalis grants the staging deploy service account permission to update Auth domains, or adds the host in Firebase Console → Authentication → Settings → Authorized domains.'
  : '\n\nSign-in uses the **staging** Firebase Auth project. The Firebase CLI tries to authorize this preview host automatically.';

const body = `${MARKER}
## Staging preview

Review this pull request in the browser **before** it is merged:

**[${previewUrl}](${previewUrl})**

- Firebase project: \`vailo-staging\` (preview channel \`${channelId}\`)
- ${expireLine}
- The live staging site and production are unchanged.${shaLine}${authLine}

Pushes to this PR update the same preview URL.
`;

async function github(path, options = {}) {
  const response = await fetch(`https://api.github.com${path}`, {
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'vailo-staging-preview',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!response.ok) {
    fail(`GitHub API ${options.method || 'GET'} ${path} failed (${response.status})`);
  }
  return data;
}

const comments = await github(
  `/repos/${repository}/issues/${prNumber}/comments?per_page=100`,
);
if (!Array.isArray(comments)) fail('unexpected GitHub comments response');

const existing = comments.find(
  (comment) => typeof comment?.body === 'string' && comment.body.includes(MARKER),
);

if (existing?.id) {
  await github(`/repos/${repository}/issues/comments/${existing.id}`, {
    method: 'PATCH',
    body: JSON.stringify({ body }),
  });
  console.log(`Updated preview comment ${existing.id} on PR #${prNumber}`);
} else {
  const created = await github(`/repos/${repository}/issues/${prNumber}/comments`, {
    method: 'POST',
    body: JSON.stringify({ body }),
  });
  console.log(`Created preview comment ${created?.id || ''} on PR #${prNumber}`);
}
