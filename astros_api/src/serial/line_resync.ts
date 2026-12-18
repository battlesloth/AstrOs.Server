/** How long the serial line may be quiet before the next message gets a line ending in front. */
export const LINE_RESYNC_IDLE_MS = 1_000;

/**
 * Keeps stray bytes on the serial line from spoiling a message (T-048). The
 * master collects bytes until a '\n', so noise that arrives while the line is
 * quiet (a Pi powering up, say) would be read as the start of the next message,
 * which is then lost. A '\n' in front makes the noise a line of its own, which
 * the master rejects; with no noise it is an empty line, rejected the same way.
 *
 * Only after a quiet spell, so a firmware upload's chunks don't each cost the
 * master an extra rejected line. Pure logic: the caller passes `now`.
 */
export class LineResync {
  private lastMessageAt: number | null = null;

  /** @param now monotonic milliseconds (`performance.now()`): a Pi's wall clock jumps after a boot. */
  frame(message: string, now: number): string {
    const quiet = this.lastMessageAt === null || now - this.lastMessageAt >= LINE_RESYNC_IDLE_MS;
    this.lastMessageAt = now;
    return quiet ? `\n${message}` : message;
  }
}
