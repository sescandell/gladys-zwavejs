import assert from 'node:assert/strict'
import test from 'node:test'

import { CommandDispatcher } from '../src/runtime/CommandDispatcher.ts'
import type { PendingState } from '../src/runtime/state.ts'
import { CommandReplies, type CommandReply } from '../src/zwave/CommandReplies.ts'
import { ZwaveJsUiClient } from '../src/zwave/ZwaveJsUiClient.ts'
import { buildTopics } from '../src/zwave/topics.ts'
import { createFakeLogger } from './helpers/fakes.ts'

/**
 * Gladys stores the commanded state as soon as the command is acked, because
 * the features declare `has_feedback: false`. The ack is therefore the only
 * way to tell the user a command did not happen.
 */

const SELECTOR = 'test'
const topics = buildTopics({ prefix: 'zwave', gateway: 'ZWAVE_GATEWAY-zwave-js-ui' })
const device = { external_id: `ext:${SELECTOR}:6` }
const dimmer = {
  external_id: `ext:${SELECTOR}:6:0:multilevel_switch:currentvalue:state`,
  category: 'switch',
  type: 'binary',
}
const relay = {
  external_id: `ext:${SELECTOR}:3:0:binary_switch:currentvalue`,
  category: 'switch',
  type: 'binary',
}

function setup(options: { connected?: boolean; timeoutMs?: number } = {}) {
  const { connected = true, timeoutMs = 50 } = options
  const replies = new CommandReplies(timeoutMs)
  const published: Array<{ topic: string; payload: string }> = []
  const states: PendingState[] = []
  const dispatcher = new CommandDispatcher({
    logger: createFakeLogger(),
    selector: SELECTOR,
    externalId: (suffix) => `ext:${SELECTOR}:${suffix}`,
    topics: () => topics,
    publish: (topic, payload) => {
      if (!connected) {
        throw new Error('The MQTT broker is not connected')
      }
      published.push({ topic, payload })
    },
    expectReply: (payload) => replies.expect(payload),
    pushStates: (pending) => states.push(...pending),
  })
  /** What Z-Wave JS UI publishes: the answer, with the request echoed back. */
  const answer = (reply: Omit<CommandReply, 'origin'>, index = 0) =>
    replies.handle({ ...reply, origin: JSON.parse(published[index]!.payload) })
  return { dispatcher, published, states, answer }
}

test('a command is refused when the broker is not connected', () => {
  const client = new ZwaveJsUiClient({
    logger: createFakeLogger(),
    onConnected: () => {},
    onDisconnected: () => {},
    onMessage: () => {},
  })

  assert.throws(() => client.send('zwave/x/set', '{}'), /not connected/)
})

test('a dispatcher whose publish throws fails the command and applies no sibling state', () => {
  const { dispatcher, states } = setup({ connected: false })

  assert.throws(() => dispatcher.setValue(device, dimmer, 1), /not connected/)
  assert.deepEqual(states, [])
})

test('the answers of Z-Wave JS UI are subscribed to', () => {
  assert.ok(topics.subscriptions.includes(topics.sendCommandReply))
  assert.ok(topics.subscriptions.includes(topics.writeValueReply))
  assert.equal(topics.sendCommandReply, 'zwave/_CLIENTS/ZWAVE_GATEWAY-zwave-js-ui/api/sendCommand')
})

test('a successful answer applies the sibling states', async () => {
  const { dispatcher, answer, states } = setup()

  const pending = dispatcher.setValue(device, dimmer, 1)
  answer({ success: true, result: { status: 255 } })
  await Promise.resolve(pending)

  assert.equal(states.length, 2)
})

test('a failed answer rejects the command and applies no sibling state', async () => {
  const { dispatcher, answer, states } = setup()

  const pending = dispatcher.setValue(device, dimmer, 1)
  answer({ success: false, message: 'Node 6 is dead' })

  await assert.rejects(Promise.resolve(pending), /Node 6 is dead/)
  assert.deepEqual(states, [])
})

test('a Supervision failure rejects a sendCommand', async () => {
  const { dispatcher, answer } = setup()

  const pending = dispatcher.setValue(device, relay, 1)
  answer({ success: true, result: { status: 2 } })

  await assert.rejects(Promise.resolve(pending), /did not execute/)
})

test('no Supervision support is not a failure', async () => {
  const { dispatcher, answer } = setup()

  const pending = dispatcher.setValue(device, relay, 1)
  answer({ success: true, result: { status: 0 } })

  await Promise.resolve(pending)
})

test('a failed writeValue status rejects the command', async () => {
  const { dispatcher, answer } = setup()
  const restore = {
    external_id: `ext:${SELECTOR}:6:0:multilevel_switch:restoreprevious`,
    category: 'switch',
    type: 'binary',
  }

  const pending = dispatcher.setValue(device, restore, 1)
  answer({ success: true, result: { status: 2 } })

  await assert.rejects(Promise.resolve(pending), /did not execute/)
})

test('silence is accepted: a sleeping node executes the command later', async () => {
  const { dispatcher, states } = setup({ timeoutMs: 10 })

  await Promise.resolve(dispatcher.setValue(device, dimmer, 1))

  assert.equal(states.length, 2)
})

test('two identical commands in flight are answered in order', async () => {
  const { dispatcher, answer } = setup()

  const first = dispatcher.setValue(device, relay, 1)
  const second = dispatcher.setValue(device, relay, 1)
  answer({ success: false, message: 'first failed' }, 0)
  answer({ success: true }, 1)

  await assert.rejects(Promise.resolve(first), /first failed/)
  await Promise.resolve(second)
})

test('an answer to another request is ignored', async () => {
  const replies = new CommandReplies(10)
  const waiter = replies.expect('{"args":[1]}')

  replies.handle({ success: false, message: 'other', origin: { args: [2] } })

  assert.equal(await waiter.reply, undefined)
})

test('a connection closing while waiting fails the command and applies no sibling state', async () => {
  const replies = new CommandReplies(1000)
  const states: PendingState[] = []
  const dispatcher = new CommandDispatcher({
    logger: createFakeLogger(),
    selector: SELECTOR,
    externalId: (suffix) => `ext:${SELECTOR}:${suffix}`,
    topics: () => topics,
    publish: () => {},
    expectReply: (payload) => replies.expect(payload),
    pushStates: (pending) => states.push(...pending),
  })

  const pending = dispatcher.setValue(device, dimmer, 1)
  replies.clear()

  await assert.rejects(Promise.resolve(pending), /connection to Z-Wave JS UI was closed/)
  assert.deepEqual(states, [])
})
