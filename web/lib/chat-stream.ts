export type ChatStreamEvent = {
  type: string;
  data: Record<string, unknown>;
};

/** Read a text/event-stream response. fetch is used so a bearer token can be sent. */
export async function readChatStream(
  url: string,
  onEvent: (event: ChatStreamEvent) => void,
  signal: AbortSignal,
  token?: string | null,
): Promise<void> {
  const res = await fetch(url, {
    signal,
    headers: {
      Accept: 'text/event-stream',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  if (!res.ok || !res.body) throw new Error('stream unavailable');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (!signal.aborted) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split('\n\n');
    buffer = chunks.pop() ?? '';
    for (const chunk of chunks) {
      let type = 'message';
      const dataLines: string[] = [];
      for (const line of chunk.split('\n')) {
        if (line.startsWith('event:')) type = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
      }
      if (dataLines.length === 0) continue;
      try {
        onEvent({ type, data: JSON.parse(dataLines.join('\n')) });
      } catch {
        /* ignore a malformed frame */
      }
    }
  }
}
