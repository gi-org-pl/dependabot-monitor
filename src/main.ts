import { SECTIONS } from './config/sections.ts';
import { sendToDiscord } from './infra/discord/discord.client.ts';
import { createGitHub } from './infra/github/github.client.ts';
import {
  formatDigest,
  summarizeChecks,
} from './service/digest/digest.service.ts';

function requireEnv(name: string): string {
  const value = process.env[name];

  if (!value) {
    throw new Error(`Missing environment variable ${name}`);
  }

  return value;
}

const dryRun = process.argv.includes('--dry-run');
const org = requireEnv('GITHUB_REPOSITORY_OWNER');
const github = createGitHub(requireEnv('GITHUB_TOKEN'));
const webhookUrl = dryRun ? null : requireEnv('DISCORD_WEBHOOK_URL');

const repositoryCount = await github.countRepositories(org);

if (repositoryCount === 0) {
  throw new Error(
    `No repositories visible in ${org}. Check that the token can read its repositories.`,
  );
}

const pullRequests = await github.findOpenDependabotPullRequests(org);

for (const pullRequest of pullRequests) {
  console.log(
    `${pullRequest.repository}#${pullRequest.number}: ${summarizeChecks(pullRequest.checks)}`,
  );
}

console.log(
  `Found ${pullRequests.length} open Dependabot pull requests in ${repositoryCount} repositories of ${org}.`,
);

const messages = formatDigest(pullRequests, new Date(), SECTIONS);
const mentionUserIds = SECTIONS.map(({ owner }) => owner.discordUserId);

if (webhookUrl) {
  for (const message of messages) {
    await sendToDiscord(webhookUrl, message, mentionUserIds);
  }

  console.log('Digest sent to Discord.');
} else {
  console.log(messages.join('\n\n'));
}
