import type { Check, PullRequest } from '../../types/pull-request.ts';

const API_URL = 'https://api.github.com/graphql';
const PAGE_SIZE = 50;
const CONTEXTS_PAGE_SIZE = 100;

const REPOSITORY_COUNT_QUERY = `
  query ($org: String!) {
    organization(login: $org) {
      repositories {
        totalCount
      }
    }
  }
`;

const CONTEXTS_FRAGMENT = `
  fragment Contexts on PullRequest {
    statusCheckRollup {
      contexts(first: ${CONTEXTS_PAGE_SIZE}, after: $contextsCursor) {
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          __typename
          ... on CheckRun {
            databaseId
            name
            status
            conclusion
            checkSuite {
              workflowRun {
                workflow {
                  name
                }
              }
            }
          }
          ... on StatusContext {
            context
            state
          }
        }
      }
    }
  }
`;

const PULL_REQUESTS_QUERY = `
  query ($search: String!, $pageSize: Int!, $cursor: String, $contextsCursor: String) {
    search(query: $search, type: ISSUE, first: $pageSize, after: $cursor) {
      pageInfo {
        hasNextPage
        endCursor
      }
      nodes {
        ... on PullRequest {
          id
          number
          title
          url
          createdAt
          repository {
            name
            repositoryTopics(first: 20) {
              nodes {
                topic {
                  name
                }
              }
            }
          }
          ...Contexts
        }
      }
    }
  }
  ${CONTEXTS_FRAGMENT}
`;

const MORE_CONTEXTS_QUERY = `
  query ($id: ID!, $contextsCursor: String) {
    node(id: $id) {
      ... on PullRequest {
        ...Contexts
      }
    }
  }
  ${CONTEXTS_FRAGMENT}
`;

type ContextNode =
  | {
      __typename: 'CheckRun';
      databaseId: number;
      name: string;
      status: string;
      conclusion: string | null;
      checkSuite: { workflowRun: { workflow: { name: string } } | null };
    }
  | { __typename: 'StatusContext'; context: string; state: string };

interface PageInfo {
  hasNextPage: boolean;
  endCursor: string | null;
}

interface RollupNode {
  statusCheckRollup: {
    contexts: { pageInfo: PageInfo; nodes: ContextNode[] };
  } | null;
}

interface PullRequestNode extends RollupNode {
  id: string;
  number: number;
  title: string;
  url: string;
  createdAt: string;
  repository: {
    name: string;
    repositoryTopics: { nodes: { topic: { name: string } }[] };
  };
}

interface PullRequestsPage {
  search: { pageInfo: PageInfo; nodes: PullRequestNode[] };
}

export interface GitHub {
  countRepositories(org: string): Promise<number>;
  findOpenDependabotPullRequests(org: string): Promise<PullRequest[]>;
}

function toCheck(node: ContextNode): Check {
  if (node.__typename === 'CheckRun') {
    const workflow = node.checkSuite.workflowRun?.workflow.name;

    return {
      kind: 'check-run',
      id: node.databaseId,
      name: workflow ? `${workflow} / ${node.name}` : node.name,
      status: node.status,
      conclusion: node.conclusion,
    };
  }

  return { kind: 'status', name: node.context, state: node.state };
}

function contextsOf(node: RollupNode) {
  return node.statusCheckRollup?.contexts ?? null;
}

export function createGitHub(token: string): GitHub {
  async function query<T>(
    document: string,
    variables: Record<string, unknown>,
  ): Promise<T> {
    const response = await fetch(API_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'User-Agent': 'dependabot-monitor',
      },
      body: JSON.stringify({ query: document, variables }),
    });

    if (!response.ok) {
      throw new Error(
        `GraphQL request returned ${response.status}: ${await response.text()}`,
      );
    }

    const { data, errors } = (await response.json()) as {
      data?: T;
      errors?: { message: string; path?: (string | number)[] }[];
    };

    if (errors?.length || !data) {
      throw new Error(
        `GraphQL request failed: ${errors?.map(({ message, path }) => (path ? `${path.join('.')}: ${message}` : message)).join('; ') ?? 'no data'}`,
      );
    }

    return data;
  }

  async function findChecks(node: PullRequestNode): Promise<Check[]> {
    const checks: Check[] = [];
    let contexts = contextsOf(node);

    while (contexts) {
      checks.push(...contexts.nodes.map(toCheck));

      if (!contexts.pageInfo.hasNextPage) {
        break;
      }

      const { node: more } = await query<{ node: RollupNode }>(
        MORE_CONTEXTS_QUERY,
        { id: node.id, contextsCursor: contexts.pageInfo.endCursor },
      );
      contexts = contextsOf(more);
    }

    return checks;
  }

  return {
    async countRepositories(org) {
      const { organization } = await query<{
        organization: { repositories: { totalCount: number } };
      }>(REPOSITORY_COUNT_QUERY, { org });

      return organization.repositories.totalCount;
    },

    async findOpenDependabotPullRequests(org) {
      const search = `org:${org} is:pr is:open author:app/dependabot archived:false`;
      const pullRequests: PullRequest[] = [];

      for (let cursor: string | null = null; ;) {
        const page: PullRequestsPage = await query<PullRequestsPage>(
          PULL_REQUESTS_QUERY,
          { search, pageSize: PAGE_SIZE, cursor },
        );

        for (const node of page.search.nodes) {
          pullRequests.push({
            repository: node.repository.name,
            topics: node.repository.repositoryTopics.nodes.map(
              ({ topic }) => topic.name,
            ),
            number: node.number,
            title: node.title,
            url: node.url,
            createdAt: node.createdAt,
            checks: await findChecks(node),
          });
        }

        if (!page.search.pageInfo.hasNextPage) {
          return pullRequests;
        }

        cursor = page.search.pageInfo.endCursor;
      }
    },
  };
}
