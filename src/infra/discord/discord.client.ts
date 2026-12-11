import { setTimeout } from 'node:timers/promises';

const SUPPRESS_EMBEDS = 1 << 2;
const TOO_MANY_REQUESTS = 429;

export async function sendToDiscord(
  webhookUrl: string,
  content: string,
  mentionUserIds: readonly string[],
) {
  for (;;) {
    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content,
        allowed_mentions: { users: mentionUserIds },
        flags: SUPPRESS_EMBEDS,
      }),
    });

    if (response.status === TOO_MANY_REQUESTS) {
      const { retry_after } = (await response.json()) as {
        retry_after: number;
      };
      await setTimeout(retry_after * 1000);
      continue;
    }

    if (!response.ok) {
      throw new Error(
        `Discord webhook returned ${response.status}: ${await response.text()}`,
      );
    }

    return;
  }
}
