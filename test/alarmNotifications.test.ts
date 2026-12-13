import assert from 'node:assert/strict'
import test from 'node:test'

import { DeviceMapper } from '../src/mapping/DeviceMapper.ts'
import type { ZwaveNode, ZwaveValue } from '../src/types/zwave.ts'

/**
 * Notification (0x71) Sensor status of the Water Alarm and CO2 Alarm types.
 *
 * Hand-written values, unlike the other notification tests: no dump of ours
 * comes from such a detector. The names and codes are the zwave-js ones
 * (`Notifications.ts`, types 0x05 and 0x03); replace them with a real dump when
 * there is one.
 */

const mapper = new DeviceMapper((suffix) => `ext:test:${suffix}`)

for (const { property, key, category } of [
  { property: 'Water Alarm', key: 'water_alarm', category: 'leak-sensor' },
  { property: 'CO2 Alarm', key: 'co2_alarm', category: 'co2-sensor' },
]) {
  const id = `ext:test:9:0:notification:${key}:sensor_status`
  const alarm: ZwaveValue = {
    id: `9-113-0-${property}-Sensor status`,
    nodeId: 9,
    commandClass: 113,
    commandClassName: 'Notification',
    endpoint: 0,
    property,
    propertyName: property,
    propertyKey: 'Sensor status',
    propertyKeyName: 'Sensor status',
    value: 0,
  }
  const node: ZwaveNode = { id: 9, name: 'n', ready: true, values: { alarm } }
  const convert = (raw: unknown) =>
    mapper.convertValue(node, alarm, raw).map((state) => [state.featureExternalId, state.state])

  test(`${property} is a read-only binary ${category}`, () => {
    const features = mapper.toDiscoveredDevice(node).features ?? []

    assert.deepEqual(
      features.map((f) => [f.external_id, f.category, f.type, f.read_only]),
      [[id, category, 'binary', true]],
    )
  })

  test(`${property} is reported with or without a location, and clears on idle`, () => {
    assert.deepEqual(convert(0), [[id, 0]])
    assert.deepEqual(convert(1), [[id, 1]], 'location provided')
    assert.deepEqual(convert(2), [[id, 1]])
    assert.deepEqual(convert(5), [], 'an unmapped notification value publishes nothing')
  })
}
