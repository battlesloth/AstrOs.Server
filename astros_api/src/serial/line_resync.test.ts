import { beforeEach, describe, expect, it } from 'vitest';
import { LINE_RESYNC_IDLE_MS, LineResync } from './line_resync.js';

describe('LineResync', () => {
  let resync: LineResync;

  beforeEach(() => {
    resync = new LineResync();
  });

  it('puts a line ending before the first message', () => {
    expect(resync.frame('first\n', 0)).toBe('\nfirst\n');
  });

  it('leaves messages that follow closely alone', () => {
    resync.frame('first\n', 5000);

    expect(resync.frame('second\n', 5000)).toBe('second\n');
    expect(resync.frame('third\n', 5000 + LINE_RESYNC_IDLE_MS - 1)).toBe('third\n');
  });

  it('puts one before a message that follows a quiet spell', () => {
    resync.frame('first\n', 5000);

    expect(resync.frame('second\n', 5000 + LINE_RESYNC_IDLE_MS)).toBe('\nsecond\n');
  });

  it('measures the quiet spell from the latest message, not the first', () => {
    // A long upload: 20 chunks, each within the limit of the one before.
    const step = LINE_RESYNC_IDLE_MS / 2;
    resync.frame('chunk 0\n', 0);

    for (let i = 1; i <= 20; i++) {
      expect(resync.frame(`chunk ${i}\n`, i * step)).toBe(`chunk ${i}\n`);
    }
  });
});
