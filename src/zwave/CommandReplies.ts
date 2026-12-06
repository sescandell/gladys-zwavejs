/**
 * Matches the answers Z-Wave JS UI publishes for `api/<name>/set` requests.
 *
 * Z-Wave JS UI answers on `api/<name>` (no `/set`), with the request payload
 * echoed back under `origin`. That echo is the only correlation id there is,
 * so a reply is matched to the pending request whose serialized payload is
 * identical. Two identical requests in flight are answered in order.
 */

/** What Z-Wave JS UI said about a request. */
export interface CommandReply {
  readonly success?: boolean
  readonly message?: string
  readonly result?: unknown
  readonly origin?: unknown
}

interface Pending {
  readonly payload: string
  readonly resolve: (reply: CommandReply | undefined) => void
  readonly reject: (error: Error) => void
  readonly timer: ReturnType<typeof setTimeout>
}

export const CONNECTION_CLOSED =
  'The connection to Z-Wave JS UI was closed before the command was confirmed'

export class CommandReplies {
  private readonly pending: Pending[] = []
  private readonly timeoutMs: number

  constructor(timeoutMs: number) {
    this.timeoutMs = timeoutMs
  }

  /**
   * Start waiting for the reply to `payload`. Resolves `undefined` on timeout:
   * silence is not a failure (a sleeping node's command is queued until it
   * wakes up, which can be hours), so the caller decides what to make of it.
   *
   * Call it BEFORE publishing, or a fast reply could arrive unmatched.
   */
  expect(payload: string): { reply: Promise<CommandReply | undefined>; cancel: () => void } {
    let entry!: Pending
    const reply = new Promise<CommandReply | undefined>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.remove(entry)
        resolve(undefined)
      }, this.timeoutMs)
      entry = { payload, resolve, reject, timer }
      this.pending.push(entry)
    })
    return {
      reply,
      cancel: () => {
        clearTimeout(entry.timer)
        this.remove(entry)
      },
    }
  }

  /** Feed a parsed message from an `api/<name>` topic. */
  handle(message: CommandReply): void {
    if (message.origin === undefined) {
      return
    }
    const key = JSON.stringify(message.origin)
    const entry = this.pending.find((candidate) => candidate.payload === key)
    if (!entry) {
      return
    }
    clearTimeout(entry.timer)
    this.remove(entry)
    entry.resolve(message)
  }

  /**
   * Release everything still waiting because the connection is gone. Unlike a
   * timeout this is a failure: the answer can no longer come, and the command
   * may never have reached the device.
   */
  clear(): void {
    for (const entry of this.pending.splice(0)) {
      clearTimeout(entry.timer)
      entry.reject(new Error(CONNECTION_CLOSED))
    }
  }

  private remove(entry: Pending): void {
    const index = this.pending.indexOf(entry)
    if (index !== -1) {
      this.pending.splice(index, 1)
    }
  }
}
