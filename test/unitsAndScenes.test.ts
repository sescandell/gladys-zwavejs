import assert from 'node:assert/strict'
import test from 'node:test'

import { DeviceMapper } from '../src/mapping/DeviceMapper.ts'
import type { ZwaveNode, ZwaveValue } from '../src/types/zwave.ts'

const SELECTOR = 'test'
const mapper = new DeviceMapper((suffix) => `ext:${SELECTOR}:${suffix}`)

function value(
  commandClass: number,
  commandClassName: string,
  property: string,
  extra: Partial<ZwaveValue> = {},
): ZwaveValue {
  return {
    id: `7-${commandClass}-0-${property}`,
    nodeId: 7,
    commandClass,
    commandClassName,
    endpoint: 0,
    property,
    propertyName: property,
    ...extra,
  }
}

const nodeWith = (...values: ZwaveValue[]): ZwaveNode => ({
  id: 7,
  name: 'n',
  ready: true,
  values: Object.fromEntries(values.map((v) => [v.id, v])),
})

const featuresOf = (...values: ZwaveValue[]) =>
  mapper.toDiscoveredDevice(nodeWith(...values)).features ?? []

// ---- Binary Sensor v2 ------------------------------------------------------

const binary = (name: string, sensorType: number) =>
  value(48, 'Binary Sensor', name, {
    type: 'boolean',
    ccSpecific: { sensorType },
    value: true,
  })

test('Binary Sensor v2 properties are named after the sensor type and expose a feature', () => {
  const expected: Array<[string, number, string]> = [
    ['Smoke', 2, 'smoke-sensor'],
    ['CO', 3, 'co-sensor'],
    ['CO2', 4, 'co2-sensor'],
    ['Water', 6, 'leak-sensor'],
    ['Door/Window', 10, 'opening-sensor'],
    ['Motion', 12, 'motion-sensor'],
    ['Tamper', 8, 'tamper'],
  ]
  for (const [name, sensorType, category] of expected) {
    const found = featuresOf(binary(name, sensorType))
    assert.equal(found.length, 1, `${name} exposes one feature`)
    assert.equal(found[0]?.category, category, name)
  }
})

test('a Door/Window contact reports open as 0, the inverted Gladys opening state', () => {
  const door = binary('Door/Window', 10)
  const node = nodeWith(door)
  const states = (raw: unknown) => mapper.convertValue(node, door, raw).map((s) => s.state)

  assert.deepEqual(states(true), [0])
  assert.deepEqual(states(false), [1])
})

test('refining a Binary Sensor category never mutates the shared template', () => {
  featuresOf(binary('Smoke', 2))
  assert.equal(featuresOf(binary('Motion', 12))[0]?.category, 'motion-sensor')
})

// ---- units -----------------------------------------------------------------

test('a Fahrenheit probe is published in Fahrenheit, a Celsius one still in Celsius', () => {
  const celsius = value(49, 'Multilevel Sensor', 'Air temperature', {
    ccSpecific: { sensorType: 1, scale: 0 },
    unit: '°C',
  })
  const fahrenheit = value(49, 'Multilevel Sensor', 'Air temperature', {
    ccSpecific: { sensorType: 1, scale: 1 },
    unit: '°F',
  })
  assert.equal(featuresOf(celsius)[0]?.unit, 'celsius')
  const f = featuresOf(fahrenheit)[0]
  assert.equal(f?.unit, 'fahrenheit')
  assert.ok((f?.max ?? 0) > 150, 'bounds follow the unit')
})

test('illuminance in percent is not labelled lux', () => {
  const lux = value(49, 'Multilevel Sensor', 'Illuminance', {
    ccSpecific: { scale: 1 },
    unit: 'Lux',
  })
  const percent = value(49, 'Multilevel Sensor', 'Illuminance', {
    ccSpecific: { scale: 0 },
    unit: '%',
  })
  assert.equal(featuresOf(lux)[0]?.unit, 'lux')
  assert.equal(featuresOf(percent)[0]?.unit, 'percent')
  assert.equal(featuresOf(percent)[0]?.max, 100)
})

test('a Fahrenheit setpoint is published in Fahrenheit', () => {
  const setpoint = value(67, 'Thermostat Setpoint', 'setpoint', {
    propertyKey: 1,
    propertyKeyName: 'Heating',
    unit: '°F',
    ccSpecific: { setpointType: 1 },
  })
  const f = featuresOf(setpoint)[0]
  assert.equal(f?.unit, 'fahrenheit')
  assert.ok((f?.max ?? 0) > 40)
})

// ---- Central Scene ---------------------------------------------------------

test('Central Scene 4x and 5x presses are converted', () => {
  const scene = value(91, 'Central Scene', 'scene', {
    propertyKey: '001',
    propertyKeyName: '001',
  })
  const node = nodeWith(scene)
  const status = (raw: number) => mapper.convertValue(node, scene, raw).map((s) => s.state)

  assert.deepEqual(status(5), [19])
  assert.deepEqual(status(6), [21])
})
