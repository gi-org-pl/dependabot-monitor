export interface Owner {
  github: string;
  discordUserId: string;
}

export interface Section {
  title: string;
  topic: string;
  owner: Owner;
}

export const SECTIONS: readonly Section[] = [
  {
    title: 'Product',
    topic: 'product',
    owner: { github: 'AdrianOrlow', discordUserId: '831962169180553256' },
  },
  {
    title: 'Engineering',
    topic: 'engineering',
    owner: { github: 'oskarbarcz', discordUserId: '1180928122535817350' },
  },
];
