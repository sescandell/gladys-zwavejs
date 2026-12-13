/** One state waiting to be published, with the policy that drives batching. */
export interface PendingState {
  readonly featureExternalId: string
  readonly state: number
  /**
   * Only the latest value of a window matters (a temperature, a meter): the
   * publisher may coalesce it. Opt-in — see StatePublisher.
   */
  readonly sampled: boolean
  /** Every occurrence counts (a button press): never deduplicated. */
  readonly event: boolean
  /**
   * When the value was really observed (ms since epoch), for a state replayed
   * from the `getNodes` cache. Absent for a live report, which is stamped by
   * the host on arrival. Without it, republishing the cache dates a silent
   * node's last value "now" and makes it look alive.
   */
  readonly observedAt?: number
}
