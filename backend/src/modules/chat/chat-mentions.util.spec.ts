import { extractChatMentionUsernames } from './chat-mentions.util';

describe('extractChatMentionUsernames', () => {
  it('returns unique usernames and caps the list', () => {
    expect(extractChatMentionUsernames('Hey @Ama and @ama, also @Kojo')).toEqual(['Ama', 'Kojo']);
    expect(extractChatMentionUsernames('@aa @bb @cc @dd @ee @ff')).toHaveLength(5);
  });

  it('ignores emails and bare @', () => {
    expect(extractChatMentionUsernames('write to name@club.com or just @')).toEqual([]);
  });
});
