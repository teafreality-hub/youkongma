import { describe, expect, it } from 'vitest';

const chatPromise = import('../src/core/chat.ts').catch(() => ({} as typeof import('../src/core/chat.ts')));

describe('chat transcript adapter', () => {
  it('exposes a source-preserving transcript parser', async () => {
    const chat = await chatPromise;
    expect(chat.parseChatTranscript).toBeTypeOf('function');
  });

  it('extracts named messages and send dates from timestamped chat text', async () => {
    const chat = await chatPromise;
    if (typeof chat.parseChatTranscript !== 'function') throw new Error('parseChatTranscript is not implemented');
    const result = chat.parseChatTranscript([
      '2026/12/05',
      '18:30 阿明 週六下午可以',
      '18:31 小林: 我晚上才行',
      '18:32 阿明：喔不對，下午三點後才可以',
      '18:33 小王：我跟阿明一樣',
      '18:35 小林 星期日也可以'
    ].join('\n'));
    expect(result.messages).toHaveLength(5);
    expect(result.messages[0]).toMatchObject({ participantName: '阿明', referenceDate: '2026-12-05', text: '週六下午可以' });
    expect(result.messages[1]).toMatchObject({ participantName: '小林', referenceDate: '2026-12-05', text: '我晚上才行' });
    expect(result.messages[2]?.source).toContain('18:32');
  });

  it('keeps unassigned lines in review instead of silently attaching them to a person', async () => {
    const chat = await chatPromise;
    if (typeof chat.parseChatTranscript !== 'function') throw new Error('parseChatTranscript is not implemented');
    const result = chat.parseChatTranscript('大家好\n週六晚上可以嗎？\n18:30 小明：可以');
    expect(result.messages).toHaveLength(2);
    expect(result.messages[0]?.participantName).toBeUndefined();
    expect(result.issues.some((issue: { code: string }) => issue.code === 'speaker-review')).toBe(true);
  });

  it('joins multi-line message continuations while preserving the original lines', async () => {
    const chat = await chatPromise;
    if (typeof chat.parseChatTranscript !== 'function') throw new Error('parseChatTranscript is not implemented');
    const result = chat.parseChatTranscript('2026/12/05\n18:30 阿明：週六下午\n三點後有空');
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0]?.text).toBe('週六下午\n三點後有空');
    expect(result.messages[0]?.source).toContain('三點後有空');
  });

  it('resolves month-day headers from the selected activity year when no message date is supplied', async () => {
    const chat = await chatPromise;
    if (typeof chat.parseChatTranscript !== 'function') throw new Error('parseChatTranscript is not implemented');
    const result = chat.parseChatTranscript('12/21\n小林：下午兩點後有空', { yearHint: 2026 });
    expect(result.messages[0]).toMatchObject({ participantName: '小林', referenceDate: '2026-12-21' });
  });
});
