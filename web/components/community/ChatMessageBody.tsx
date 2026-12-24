'use client';

const TOKEN = /(^|[^a-zA-Z0-9_])(@[a-zA-Z0-9_]{2,30})\b/g;

export function ChatMessageBody({
  content,
  currentUsername,
  onMention,
}: {
  content: string;
  currentUsername?: string | null;
  onMention?: (username: string) => void;
}) {
  const nodes: Array<{ text: string; mention?: string }> = [];
  let last = 0;
  for (const match of content.matchAll(TOKEN)) {
    const full = match[0];
    const prefix = match[1] ?? '';
    const mention = match[2];
    const index = match.index ?? 0;
    if (index > last) nodes.push({ text: content.slice(last, index) });
    if (prefix) nodes.push({ text: prefix });
    nodes.push({ text: mention, mention: mention.slice(1) });
    last = index + full.length;
  }
  if (last < content.length) nodes.push({ text: content.slice(last) });
  if (nodes.length === 0) nodes.push({ text: content });

  return (
    <p className="text-[var(--text)] text-sm leading-relaxed break-words">
      {nodes.map((part, idx) => {
        if (!part.mention) {
          return <span key={idx}>{part.text}</span>;
        }
        const username = part.mention;
        const mine = !!currentUsername && username.toLowerCase() === currentUsername.toLowerCase();
        return (
          <button
            key={idx}
            type="button"
            onClick={() => onMention?.(username)}
            className={`inline rounded px-0.5 font-semibold ${
              mine
                ? 'bg-[var(--primary)] text-white'
                : 'bg-[var(--primary-light)] text-[var(--primary)] hover:underline'
            }`}
          >
            {part.text}
          </button>
        );
      })}
    </p>
  );
}
