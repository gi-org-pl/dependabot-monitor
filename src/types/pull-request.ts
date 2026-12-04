export type Check =
  | {
      kind: 'check-run';
      id: number;
      name: string;
      status: string;
      conclusion: string | null;
    }
  | { kind: 'status'; name: string; state: string };

export interface PullRequest {
  repository: string;
  topics: string[];
  number: number;
  title: string;
  url: string;
  createdAt: string;
  checks: Check[];
}
