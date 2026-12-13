import assert from 'node:assert/strict'
import test from 'node:test'

import {
  resolveBroker,
  resolveTopicSettings,
  sameBroker,
  sameTopicSettings,
  TOPIC_SETTINGS,
} from '../src/config.ts'

const SELECTOR = 'ext-dev-test'

test('an empty broker URL means "not configured", not a broken connection', () => {
  assert.equal(resolveBroker({}, SELECTOR), undefined)
  assert.equal(resolveBroker({ mqtt_url: '   ' }, SELECTOR), undefined)
})

test('surrounding whitespace is forgiven on the URL and the username', () => {
  const broker = resolveBroker(
    { mqtt_url: '  mqtt://host:1884 ', mqtt_username: ' gladys ' },
    SELECTOR,
  )
  assert.equal(broker?.url, 'mqtt://host:1884')
  assert.equal(broker?.username, 'gladys')
})

test('the password is passed through verbatim, spaces included', () => {
  // Trimming a password turns a valid credential into an authentication
  // failure the user cannot diagnose: the field is a secret, so they cannot
  // even look at what was stored.
  const broker = resolveBroker(
    { mqtt_url: 'mqtt://host:1884', mqtt_password: '  s3cr3t  ' },
    SELECTOR,
  )
  assert.equal(broker?.password, '  s3cr3t  ')
})

test('empty credentials are omitted rather than sent as empty strings', () => {
  const broker = resolveBroker(
    { mqtt_url: 'mqtt://host:1884', mqtt_username: '', mqtt_password: '' },
    SELECTOR,
  )
  assert.equal(broker?.username, undefined)
  assert.equal(broker?.password, undefined)
})

test('the client id is stable across reconnections', () => {
  const first = resolveBroker({ mqtt_url: 'mqtt://host:1884' }, SELECTOR)
  const second = resolveBroker({ mqtt_url: 'mqtt://host:1884' }, SELECTOR)
  assert.equal(first?.clientId, second?.clientId)
})

test('sameBroker only ignores what does not affect the connection', () => {
  const base = resolveBroker({ mqtt_url: 'mqtt://host:1884', mqtt_password: 'a' }, SELECTOR)
  const samePassword = resolveBroker({ mqtt_url: 'mqtt://host:1884', mqtt_password: 'a' }, SELECTOR)
  const otherPassword = resolveBroker(
    { mqtt_url: 'mqtt://host:1884', mqtt_password: 'b' },
    SELECTOR,
  )

  assert.equal(sameBroker(base, samePassword), true)
  assert.equal(sameBroker(base, otherPassword), false)
  assert.equal(sameBroker(base, undefined), false)
  assert.equal(sameBroker(undefined, undefined), true)
})

test('the default topic coordinates are the historical ones', () => {
  // Frozen: an installation that never fills in Name and Prefix must keep
  // listening where it always did.
  assert.deepEqual(TOPIC_SETTINGS, {
    prefix: 'zwave',
    gateway: 'ZWAVE_GATEWAY-zwave-js-ui',
  })
  assert.deepEqual(resolveTopicSettings({}), TOPIC_SETTINGS)
  assert.deepEqual(resolveTopicSettings({ zwave_name: '  ', mqtt_prefix: '' }), TOPIC_SETTINGS)
})

test('Name and Prefix are configurable', () => {
  const settings = resolveTopicSettings({
    zwave_name: ' my-stick ',
    mqtt_prefix: 'home/zwave',
  })
  assert.deepEqual(settings, {
    prefix: 'home/zwave',
    gateway: 'ZWAVE_GATEWAY-my-stick',
  })
})

test('the prefix is used verbatim, a leading slash included', () => {
  // Z-Wave JS UI does not normalise it: "/zwave" really publishes under
  // "/zwave/...".
  assert.equal(resolveTopicSettings({ mqtt_prefix: '/zwave' }).prefix, '/zwave')
  assert.equal(resolveTopicSettings({ mqtt_prefix: 'zwave/' }).prefix, 'zwave/')
})

const gateway = (zwave_name: string) => resolveTopicSettings({ zwave_name }).gateway

test('the name is sanitized the way Z-Wave JS UI does it', () => {
  assert.equal(gateway('Mon Zwave'), 'ZWAVE_GATEWAY-Mon_Zwave')
  assert.equal(gateway('zwave.js'), 'ZWAVE_GATEWAY-zwavejs')
  assert.equal(gateway('Cuisine été'), 'ZWAVE_GATEWAY-Cuisine_été')
  assert.equal(gateway('zwave-js_ui'), 'ZWAVE_GATEWAY-zwave-js_ui')
})

test('sameTopicSettings detects a moved topic tree', () => {
  assert.equal(sameTopicSettings(resolveTopicSettings({}), TOPIC_SETTINGS), true)
  assert.equal(sameTopicSettings(resolveTopicSettings({ zwave_name: 'x' }), TOPIC_SETTINGS), false)
  assert.equal(sameTopicSettings(resolveTopicSettings({ mqtt_prefix: 'x' }), TOPIC_SETTINGS), false)
})
