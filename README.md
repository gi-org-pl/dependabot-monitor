![dependabot-monitor header](.github/image/header.png)

# dependabot-monitor

Posts the open Dependabot pull requests in the `gi-org-pl` organization to Discord.

Every day at 08:50 Warsaw time, it lists each pull request with its link and check results, and marks the ones opened
in the last 24 hours.

## Development

```shell
npm ci
npm test
npm run typecheck
npm run format
GITHUB_REPOSITORY_OWNER=gi-org-pl GITHUB_TOKEN="$(gh auth token)" npm run dry-run
```
