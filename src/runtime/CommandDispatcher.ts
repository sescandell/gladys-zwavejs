import type { Device, DeviceFeature, Logger } from '@gladysassistant/integration-sdk'

import { parseFeatureId, featureSuffix, type ParsedFeatureId } from '../mapping/externalId.ts'
import type { Topics } from '../zwave/topics.ts'
import type { CommandReply } from '../zwave/CommandReplies.ts'
import { getCommandClass, resolveCommand } from '../zwave/commandClasses/index.ts'
import type { SiblingStateUpdate } from '../zwave/commandClasses/types.ts'
import type { PendingState } from './state.ts'

export interface ReplyWaiter {
  /** Resolves `undefined` when no answer came in time. */
  readonly reply: Promise<CommandReply | undefined>
  readonly cancel: () => void
}

export interface CommandDispatcherOptions {
  readonly logger: Logger
  readonly selector: string
  readonly externalId: (suffix: string) => string
  readonly topics: () => Topics
  /** Throws when the message cannot be handed to the broker. */
  readonly publish: (topic: string, payload: string) => void
  /**
   * Start waiting for Z-Wave JS UI's answer to a request. Absent, commands
   * are fire-and-forget. Called BEFORE `publish`, so a fast answer is not lost.
   */
  readonly expectReply?: (payload: string) => ReplyWaiter
  /** Applies the sibling states locally, right after the command is sent. */
  readonly pushStates: (states: readonly PendingState[]) => void
}

/**
 * zwave-js `SetValueStatus` values that mean the write did not happen
 * (NoDeviceSupport, Fail, EndpointNotFound, NotImplemented, InvalidValue).
 * Working (1) and the two Success codes are deliberately absent.
 */
const WRITE_FAILURES: ReadonlySet<number> = new Set([0, 2, 3, 4, 5])

/**
 * `SupervisionStatus.Fail`. NoSupport (0) is not a failure for a command: the
 * node simply does not confirm, and the command was still sent.
 */
const SUPERVISION_FAIL = 2

/**
 * Translates a Gladys command into a Z-Wave JS UI MQTT message.
 *
 * Everything needed is derived from the feature external id and the command
 * class registry — no node cache lookup, so a command works right after a
 * restart, before the first scan has answered.
 */
export class CommandDispatcher {
  private readonly options: CommandDispatcherOptions

  constructor(options: CommandDispatcherOptions) {
    this.options = options
  }

  /**
   * Throwing, or rejecting, is how the SDK acks the command as failed.
   * Everything that can be checked locally throws synchronously; the promise
   * only exists to wait for Z-Wave JS UI's answer.
   */
  setValue(_device: Device, feature: DeviceFeature, value: number): void | Promise<void> {
    const externalId = feature.external_id
    const parsed = parseFeatureId(externalId, this.options.selector)
    if (!parsed) {
      throw new Error(`Unknown Z-Wave feature id: "${externalId}"`)
    }

    const module = getCommandClass(parsed.commandClassName)
    if (!module) {
      throw new Error(`Unsupported command class "${parsed.commandClassName}" for "${externalId}"`)
    }

    const resolved = resolveCommand(module, parsed.propertyName, parsed.trailing, feature.category)
    if (!resolved) {
      throw new Error(`Feature "${externalId}" is not commandable`)
    }

    const command = resolved.build(value)
    const target = {
      nodeId: parsed.nodeId,
      commandClass: module.id,
      endpoint: parsed.endpoint,
    }
    const topics = this.options.topics()

    let topic: string
    let payload: string
    if (command.api === 'sendCommand') {
      // https://zwave-js.github.io/zwave-js-ui/#/guide/mqtt?id=sendcommand
      topic = topics.sendCommand
      payload = JSON.stringify({ args: [target, command.name, command.args] })
    } else {
      // https://zwave-js.github.io/zwave-js-ui/#/guide/mqtt?id=writevalue
      const valueId = {
        ...target,
        property: command.name,
        // Only carried when the property exists several times on the command
        // class (thermostat setpoints); omitted otherwise, as zwave-js expects.
        ...(command.propertyKey === undefined ? {} : { propertyKey: command.propertyKey }),
      }
      topic = topics.writeValue
      payload = JSON.stringify({ args: [valueId, command.args[0]] })
    }

    const waiter = this.options.expectReply?.(payload)
    try {
      this.options.publish(topic, payload)
    } catch (error) {
      waiter?.cancel()
      throw error
    }

    if (!waiter) {
      this.applySiblingStates(parsed, resolved.propertyKeyName, command.stateUpdates)
      return
    }
    // The siblings follow the answer, not the request: a command that failed
    // must not leave the UI showing a state the device never reached.
    return waiter.reply.then((reply) => {
      this.checkReply(reply, command.api, externalId)
      this.applySiblingStates(parsed, resolved.propertyKeyName, command.stateUpdates)
    })
  }

  /**
   * Turn Z-Wave JS UI's answer into an error when the command failed.
   *
   * No answer is NOT a failure: the command was delivered, and a sleeping
   * node only executes it when it wakes up. Failing there would tell the user
   * a working command did not work.
   */
  private checkReply(
    reply: CommandReply | undefined,
    api: 'sendCommand' | 'writeValue',
    externalId: string,
  ): void {
    if (!reply) {
      this.options.logger.debug(`No answer from Z-Wave JS UI for "${externalId}"`)
      return
    }
    if (reply.success === false) {
      throw new Error(reply.message ?? `Z-Wave JS UI refused the command on "${externalId}"`)
    }
    const status = (reply.result as { status?: unknown } | undefined)?.status
    if (typeof status !== 'number') {
      return
    }
    const failed = api === 'writeValue' ? WRITE_FAILURES.has(status) : status === SUPERVISION_FAIL
    if (failed) {
      throw new Error(
        (reply.result as { message?: string }).message ??
          `The device did not execute the command on "${externalId}" (status ${status})`,
      )
    }
  }

  /**
   * Keep the sibling features coherent without waiting for the device to
   * report: setting a dimmer to 0 also turns its virtual on/off state off.
   *
   * The commanded feature itself is NOT republished — the Gladys core already
   * saves it, because every writable feature here declares
   * `has_feedback: false`. Publishing it again would just duplicate the state.
   */
  private applySiblingStates(
    parsed: ParsedFeatureId,
    sourceKey: string,
    updates: readonly SiblingStateUpdate[],
  ): void {
    if (updates.length === 0) {
      return
    }

    const states: PendingState[] = updates.map((update) => ({
      featureExternalId: this.options.externalId(
        featureSuffix(
          parsed.nodeId,
          parsed.commandClassName,
          parsed.endpoint,
          update.propertyName ?? parsed.propertyName,
          update.propertyName ? (update.propertyKeyName ?? '') : sourceKey,
          update.featureName ?? '',
        ),
      ),
      state: update.value,
      sampled: false,
      event: false,
    }))

    this.options.pushStates(states)
  }
}
