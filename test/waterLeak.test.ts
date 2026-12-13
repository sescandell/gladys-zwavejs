import assert from 'node:assert/strict'
import test from 'node:test'

import { DeviceMapper } from '../src/mapping/DeviceMapper.ts'
import type { ZwaveNode, ZwaveValue } from '../src/types/zwave.ts'

/**
 * Notification (0x71) Water Alarm / Sensor status: a water leak detector.
 *
 * Hand-written value, unlike the other notification tests: no dump of ours
 * comes from a leak detector. The names and codes are the zwave-js ones
 * (`Notifications.ts`, type 0x05); replace it with a real dump when there is one.
 */

const ID = 'ext:test:9:0:notification:water_alarm:sensor_status'

const leak: ZwaveValue = {
  id: '9-113-0-Water Alarm-Sensor status',
  nodeId: 9,
  commandClass: 113,
  commandClassName: 'Notification',
  endpoint: 0,
  property: 'Water Alarm',
  propertyName: 'Water Alarm',
  propertyKey: 'Sensor status',
  propertyKeyName: 'Sensor status',
  value: 0,
}
const node: ZwaveNode = { id: 9, name: 'n', ready: true, values: { leak } }
const mapper = new DeviceMapper((suffix) => `ext:test:${suffix}`)

const convert = (raw: unknown) =>
  mapper.convertValue(node, leak, raw).map((state) => [state.featureExternalId, state.state])

test('a water alarm is a read-only binary leak sensor', () => {
  const features = mapper.toDiscoveredDevice(node).features ?? []

  assert.deepEqual(
    features.map((f) => [f.external_id, f.category, f.type, f.read_only]),
    [[ID, 'leak-sensor', 'binary', true]],
  )
})

test('a leak is reported with or without a location, and clears on idle', () => {
  assert.deepEqual(convert(0), [[ID, 0]])
  assert.deepEqual(convert(1), [[ID, 1]], 'location provided')
  assert.deepEqual(convert(2), [[ID, 1]])
  assert.deepEqual(convert(5), [], 'an unmapped notification value publishes nothing')
})
