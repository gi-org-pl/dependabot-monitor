import type { Section } from '../../config/sections.ts';
import type { Check, PullRequest } from '../../types/pull-request.ts';

export const MESSAGE_LIMIT = 2000;
export const NEW_WITHIN_HOURS = 24;
export const LISTED_FAILURES = 5;

const OTHER_SECTION = 'Other';

type CheckState = 'passed' | 'failed' | 'pending';

const PASSED_CONCLUSIONS = new Set(['SUCCESS', 'NEUTRAL', 'SKIPPED']);
const PENDING_STATES = new Set(['PENDING', 'EXPECTED']);

export function checkState(check: Check): CheckState {
  if (check.kind === 'status') {
    if (check.state === 'SUCCESS') {
      return 'passed';
    }

    return PENDING_STATES.has(check.state) ? 'pending' : 'failed';
  }

  if (check.status !== 'COMPLETED') {
    return 'pending';
  }

  return PASSED_CONCLUSIONS.has(check.conclusion ?? '') ? 'passed' : 'failed';
}

export function latestChecks(checks: Check[]): Check[] {
  const latest = new Map<string, Check>();

  for (const check of checks) {
    const key = `${check.kind}:${check.name}`;
    const current = latest.get(key);

    if (
      !current ||
      (check.kind === 'check-run' &&
        current.kind === 'check-run' &&
        check.id > current.id)
    ) {
      latest.set(key, check);
    }
  }

  return [...latest.values()];
}

export function summarizeChecks(allChecks: Check[]): string {
  const checks = latestChecks(allChecks);

  if (checks.length === 0) {
    return 'no checks';
  }

  const total = checks.length;
  const noun = total === 1 ? 'check' : 'checks';
  const failed = checks.filter((check) => checkState(check) === 'failed');
  const pending = checks.filter((check) => checkState(check) === 'pending');

  if (failed.length > 0) {
    const names = failed
      .slice(0, LISTED_FAILURES)
      .map(({ name }) => `\`${name.replaceAll('`', '')}\``);
    const more = failed.length - names.length;

    if (more > 0) {
      names.push(`+${more} more`);
    }

    return `❌ ${failed.length} of ${total} ${noun} failed: ${names.join(', ')}`;
  }

  if (pending.length > 0) {
    return `⏳ ${pending.length} of ${total} ${noun} pending`;
  }

  return `✅ ${total} ${noun} passed`;
}

function escapeMarkdown(text: string): string {
  return text.replace(/[\\`*_~|[\]<>]/g, '\\$&');
}

function isNew(pullRequest: PullRequest, now: Date): boolean {
  return (
    now.getTime() - Date.parse(pullRequest.createdAt) <
    NEW_WITHIN_HOURS * 3_600_000
  );
}

function formatLine(pullRequest: PullRequest, now: Date): string {
  const marker = isNew(pullRequest, now) ? '🆕 ' : '';
  const link = `[${escapeMarkdown(pullRequest.title)}](${pullRequest.url})`;

  return `- ${marker}**${pullRequest.repository}**: ${link} · ${summarizeChecks(pullRequest.checks)}`;
}

function plural(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

function sectionOf(
  pullRequest: PullRequest,
  sections: readonly Section[],
): Section | undefined {
  return sections.find(({ topic }) => pullRequest.topics.includes(topic));
}

function splitIntoMessages(blocks: string[]): string[] {
  const messages: string[] = [];
  let current = '';

  for (const block of blocks) {
    if (current && current.length + 1 + block.length > MESSAGE_LIMIT) {
      messages.push(current);
      current = block;
    } else {
      current = current ? `${current}\n${block}` : block;
    }
  }

  messages.push(current);

  return messages;
}

export function formatDigest(
  pullRequests: PullRequest[],
  now: Date,
  sections: readonly Section[],
): string[] {
  if (pullRequests.length === 0) {
    return ['✅ **Dependabot: no open pull requests**'];
  }

  const sorted = pullRequests.toSorted(
    (a, b) =>
      a.repository.localeCompare(b.repository) ||
      Date.parse(a.createdAt) - Date.parse(b.createdAt),
  );
  const repositories = new Set(sorted.map(({ repository }) => repository));
  const newCount = sorted.filter((pullRequest) =>
    isNew(pullRequest, now),
  ).length;

  const counts = `${plural(sorted.length, 'open pull request', 'open pull requests')} in ${plural(repositories.size, 'repository', 'repositories')}`;
  const news = newCount > 0 ? `, ${newCount} new since yesterday` : '';

  const blocks = [`📦 **Dependabot: ${counts}${news}**`];

  const groups = [
    ...sections.map((section) => ({
      title: section.title,
      mention: `<@${section.owner.discordUserId}>`,
      pullRequests: sorted.filter(
        (pullRequest) => sectionOf(pullRequest, sections) === section,
      ),
    })),
    {
      title: OTHER_SECTION,
      mention: null,
      pullRequests: sorted.filter(
        (pullRequest) => !sectionOf(pullRequest, sections),
      ),
    },
  ];

  for (const group of groups) {
    const lines = group.pullRequests.map((pullRequest) =>
      formatLine(pullRequest, now),
    );
    const [first, ...rest] = lines;

    if (first) {
      const heading = `### ${group.title} (${lines.length})`;
      const head = group.mention ? [heading, group.mention] : [heading];

      blocks.push([...head, first].join('\n'), ...rest);
    }
  }

  return splitIntoMessages(blocks);
}
