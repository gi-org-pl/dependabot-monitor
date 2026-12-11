import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Section } from '../../config/sections.ts';
import type { Check, PullRequest } from '../../types/pull-request.ts';
import {
  MESSAGE_LIMIT,
  checkState,
  formatDigest,
  latestChecks,
  summarizeChecks,
} from './digest.service.ts';

const now = new Date('2026-12-03T07:50:00Z');
const sections: Section[] = [
  {
    title: 'Product',
    topic: 'product',
    owner: { github: 'product-owner', discordUserId: '111' },
  },
  {
    title: 'Engineering',
    topic: 'engineering',
    owner: { github: 'engineering-owner', discordUserId: '222' },
  },
];
let nextId = 1;

function checkRun(
  name: string,
  status: string,
  conclusion: string | null = null,
  id = nextId++,
): Check {
  return { kind: 'check-run', id, name, status, conclusion };
}

function pullRequest(overrides: Partial<PullRequest> = {}): PullRequest {
  return {
    repository: 'athena',
    topics: ['product'],
    number: 12,
    title: 'Bump the "dependencies" group with 1 update',
    url: 'https://github.com/gi-org-pl/athena/pull/12',
    createdAt: '2026-11-30T05:00:00Z',
    checks: [
      checkRun('files', 'COMPLETED', 'SUCCESS'),
      checkRun('code', 'COMPLETED', 'SUCCESS'),
    ],
    ...overrides,
  };
}

describe('checkState', () => {
  it('treats successful, neutral and skipped check runs as passed', () => {
    for (const conclusion of ['SUCCESS', 'NEUTRAL', 'SKIPPED']) {
      assert.equal(
        checkState(checkRun('code', 'COMPLETED', conclusion)),
        'passed',
      );
    }
  });

  it('treats any other conclusion as failed', () => {
    for (const conclusion of [
      'FAILURE',
      'CANCELLED',
      'TIMED_OUT',
      'ACTION_REQUIRED',
    ]) {
      assert.equal(
        checkState(checkRun('code', 'COMPLETED', conclusion)),
        'failed',
      );
    }
  });

  it('treats a check run that has not completed as pending', () => {
    for (const status of ['QUEUED', 'IN_PROGRESS', 'WAITING']) {
      assert.equal(checkState(checkRun('code', status)), 'pending');
    }
  });

  it('maps commit statuses', () => {
    const status = (state: string): Check => ({
      kind: 'status',
      name: 'ci/legacy',
      state,
    });

    assert.equal(checkState(status('SUCCESS')), 'passed');
    assert.equal(checkState(status('PENDING')), 'pending');
    assert.equal(checkState(status('EXPECTED')), 'pending');
    assert.equal(checkState(status('FAILURE')), 'failed');
    assert.equal(checkState(status('ERROR')), 'failed');
  });
});

describe('latestChecks', () => {
  it('keeps only the latest run of each check', () => {
    const latest = latestChecks([
      checkRun('integrate / code', 'COMPLETED', 'FAILURE', 10),
      checkRun('integrate / code', 'COMPLETED', 'SUCCESS', 12),
      checkRun('integrate / files', 'COMPLETED', 'SUCCESS', 11),
      checkRun('integrate / code', 'COMPLETED', 'FAILURE', 9),
    ]);

    assert.deepEqual(latest, [
      checkRun('integrate / code', 'COMPLETED', 'SUCCESS', 12),
      checkRun('integrate / files', 'COMPLETED', 'SUCCESS', 11),
    ]);
  });
});

describe('summarizeChecks', () => {
  it('reports a pull request without checks', () => {
    assert.equal(summarizeChecks([]), 'no checks');
  });

  it('reports all checks passed', () => {
    assert.equal(summarizeChecks(pullRequest().checks), '✅ 2 checks passed');
  });

  it('names the failed checks, even when others are pending', () => {
    assert.equal(
      summarizeChecks([
        checkRun('files', 'COMPLETED', 'SUCCESS'),
        checkRun('code', 'COMPLETED', 'FAILURE'),
        checkRun('plan', 'IN_PROGRESS'),
      ]),
      '❌ 1 of 3 checks failed: `code`',
    );
  });

  it('reports pending checks when none failed', () => {
    assert.equal(
      summarizeChecks([
        checkRun('files', 'COMPLETED', 'SUCCESS'),
        checkRun('code', 'QUEUED'),
      ]),
      '⏳ 1 of 2 checks pending',
    );
  });

  it('lists the first failed checks and counts the rest', () => {
    const checks = Array.from({ length: 7 }, (_, index) =>
      checkRun(`frontend-ci / job ${index}`, 'COMPLETED', 'FAILURE'),
    );

    assert.equal(
      summarizeChecks(checks),
      '❌ 7 of 7 checks failed: `frontend-ci / job 0`, `frontend-ci / job 1`, `frontend-ci / job 2`, `frontend-ci / job 3`, `frontend-ci / job 4`, +2 more',
    );
  });

  it('counts only the latest run of a re-run check', () => {
    assert.equal(
      summarizeChecks([
        checkRun('integrate / code', 'COMPLETED', 'FAILURE', 1),
        checkRun('integrate / code', 'COMPLETED', 'SUCCESS', 2),
      ]),
      '✅ 1 check passed',
    );
  });

  it('uses the singular noun for a single check', () => {
    assert.equal(
      summarizeChecks([checkRun('code', 'COMPLETED', 'SUCCESS')]),
      '✅ 1 check passed',
    );
  });
});

describe('formatDigest', () => {
  it('reports that nothing is open', () => {
    assert.deepEqual(formatDigest([], now, sections), [
      '✅ **Dependabot: no open pull requests**',
    ]);
  });

  it('groups pull requests by topic, in both groups for a repository with both topics, and tags the owner of each group', () => {
    const digest = formatDigest(
      [
        pullRequest({
          repository: 'vpn',
          topics: [],
          title:
            'Bump aws-actions/configure-aws-credentials from 6.3.0 to 6.3.1',
          url: 'https://github.com/gi-org-pl/vpn/pull/3',
          createdAt: '2026-12-03T05:00:00Z',
          checks: [],
        }),
        pullRequest({
          repository: 'iac-drift-monitor',
          topics: ['engineering'],
          url: 'https://github.com/gi-org-pl/iac-drift-monitor/pull/6',
        }),
        pullRequest({
          repository: 'gi-tech-standards',
          topics: ['engineering', 'product'],
          url: 'https://github.com/gi-org-pl/gi-tech-standards/pull/5',
        }),
        pullRequest({
          number: 14,
          title: 'Bump body-parser from 2.3.0 to 2.4.0',
          url: 'https://github.com/gi-org-pl/athena/pull/14',
          createdAt: '2026-12-02T09:00:00Z',
          checks: [checkRun('code', 'COMPLETED', 'FAILURE')],
        }),
        pullRequest(),
      ],
      now,
      sections,
    );

    assert.deepEqual(digest, [
      [
        '📦 **Dependabot: 5 open pull requests in 4 repositories, 2 new since yesterday**',
        '### Product (3)',
        '<@111>',
        '- **athena**: [Bump the "dependencies" group with 1 update](https://github.com/gi-org-pl/athena/pull/12) · ✅ 2 checks passed',
        '- 🆕 **athena**: [Bump body-parser from 2.3.0 to 2.4.0](https://github.com/gi-org-pl/athena/pull/14) · ❌ 1 of 1 check failed: `code`',
        '- **gi-tech-standards**: [Bump the "dependencies" group with 1 update](https://github.com/gi-org-pl/gi-tech-standards/pull/5) · ✅ 2 checks passed',
        '### Engineering (2)',
        '<@222>',
        '- **gi-tech-standards**: [Bump the "dependencies" group with 1 update](https://github.com/gi-org-pl/gi-tech-standards/pull/5) · ✅ 2 checks passed',
        '- **iac-drift-monitor**: [Bump the "dependencies" group with 1 update](https://github.com/gi-org-pl/iac-drift-monitor/pull/6) · ✅ 2 checks passed',
        '### Other (1)',
        '- 🆕 **vpn**: [Bump aws-actions/configure-aws-credentials from 6.3.0 to 6.3.1](https://github.com/gi-org-pl/vpn/pull/3) · no checks',
      ].join('\n'),
    ]);
  });

  it('leaves out sections without pull requests', () => {
    const [digest] = formatDigest(
      [pullRequest({ repository: 'vpn', topics: ['infra'] })],
      now,
      sections,
    );

    assert.doesNotMatch(digest ?? '', /### (Product|Engineering)/);
    assert.doesNotMatch(digest ?? '', /<@/);
    assert.match(digest ?? '', /### Other \(1\)\n- \*\*vpn\*\*/);
  });

  it('leaves out the new count when nothing is new', () => {
    assert.equal(
      formatDigest([pullRequest()], now, sections)[0]?.split('\n')[0],
      '📦 **Dependabot: 1 open pull request in 1 repository**',
    );
  });

  it('escapes Markdown in titles', () => {
    const [digest] = formatDigest(
      [pullRequest({ title: 'Bump [npm_and_yarn] `@scope/pkg` <@123>' })],
      now,
      sections,
    );

    assert.match(
      digest ?? '',
      /\[Bump \\\[npm\\_and\\_yarn\\\] \\`@scope\/pkg\\` \\<@123\\>\]\(/,
    );
  });

  it('splits a long digest into messages within the Discord limit', () => {
    const pullRequests = Array.from({ length: 40 }, (_, index) =>
      pullRequest({
        repository: `repository-${String(index).padStart(2, '0')}`,
        number: index,
        url: `https://github.com/gi-org-pl/repository-${index}/pull/${index}`,
      }),
    );

    const messages = formatDigest(pullRequests, now, sections);
    const lines = messages.flatMap((message) => message.split('\n'));

    assert.ok(messages.length > 1);
    assert.ok(messages.every((message) => message.length <= MESSAGE_LIMIT));
    assert.equal(lines.length, 43);
    assert.match(lines[0] ?? '', /40 open pull requests in 40 repositories/);
    assert.match(lines[42] ?? '', /repository-39/);
  });

  it('keeps a section heading and its tag with the first pull request', () => {
    for (let productCount = 1; productCount <= 60; productCount++) {
      const pullRequests = Array.from({ length: 70 }, (_, index) =>
        pullRequest({
          repository: `repository-${String(index).padStart(2, '0')}`,
          topics: index < productCount ? ['product'] : ['engineering'],
          url: `https://github.com/gi-org-pl/repository-${index}/pull/${index}`,
        }),
      );

      for (const message of formatDigest(pullRequests, now, sections)) {
        assert.match(message.split('\n').at(-1) ?? '', /^- /);
      }
    }
  });
});
