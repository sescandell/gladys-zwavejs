import assert from 'node:assert/strict'
import test from 'node:test'

import { DeviceMapper } from '../src/mapping/DeviceMapper.ts'
import type { ZwaveNode, ZwaveValue } from '../src/types/zwave.ts'

const mapper = new DeviceMapper((suffix) => `ext:test:${suffix}`)

const binary = (property: string, sensorType: number, endpoint = 0): ZwaveValue => ({
  id: `7-48-${endpoint}-${property}`,
  nodeId: 7,
  commandClass: 48,
  commandClassName: 'Binary Sensor',
  endpoint,
  property,
  propertyName: property,
  ccSpecific: { sensorType },
})

const notification = (property: string, propertyKey: string, endpoint = 0): ZwaveValue => ({
  id: `7-113-${endpoint}-${property}-${propertyKey}`,
  nodeId: 7,
  commandClass: 113,
  commandClassName: 'Notification',
  endpoint,
  property,
  propertyName: property,
  propertyKey,
  propertyKeyName: propertyKey,
})

const MOTION_NOTIFICATION = notification('Home Security', 'Motion sensor status')
const WATER_NOTIFICATION = notification('Water Alarm', 'Sensor status')
const COVER_NOTIFICATION = notification('Home Security', 'Cover status')
const DOOR_NOTIFICATION = notification('Access Control', 'Door state (simple)')

const categories = (...values: ZwaveValue[]) => {
  const node: ZwaveNode = {
    id: 7,
    name: 'n',
    ready: true,
    values: Object.fromEntries(values.map((v) => [v.id, v])),
  }
  return (mapper.toDiscoveredDevice(node).features ?? []).map(
    (f) => `${f.category}@${f.external_id.split(':')[3]}`,
  )
}

test('Motion reported by both Notification and Binary Sensor yields only the Notification', () => {
  assert.deepEqual(categories(binary('Motion', 12), MOTION_NOTIFICATION), ['motion-sensor@0'])
  assert.ok(
    (mapper.toDiscoveredDevice({
      id: 7,
      values: { a: binary('Motion', 12), b: MOTION_NOTIFICATION },
    }).features ?? [])[0]?.external_id.includes('notification'),
  )
})

test('Door/Window duplicated by a Notification yields only the Notification', () => {
  assert.deepEqual(categories(binary('Door/Window', 10), DOOR_NOTIFICATION), ['opening-sensor@0'])
})

test('Smoke and CO duplicated by a Notification yield only the Notification', () => {
  assert.deepEqual(categories(binary('Smoke', 2), notification('Smoke Alarm', 'Sensor status')), [
    'smoke-sensor@0',
  ])
  assert.deepEqual(categories(binary('CO', 3), notification('CO Alarm', 'Sensor status')), [
    'co-sensor@0',
  ])
})

test('Water and Tamper duplicated by a Notification yield only the Notification', () => {
  assert.deepEqual(categories(binary('Water', 6), WATER_NOTIFICATION), ['leak-sensor@0'])
  assert.deepEqual(categories(binary('Tamper', 8), COVER_NOTIFICATION), ['tamper@0'])
})

test('a Binary Sensor alone is kept: it is then the only source', () => {
  assert.deepEqual(categories(binary('Motion', 12)), ['motion-sensor@0'])
  assert.deepEqual(categories(binary('Smoke', 2)), ['smoke-sensor@0'])
  assert.deepEqual(categories(binary('Water', 6)), ['leak-sensor@0'])
  assert.deepEqual(categories(binary('Tamper', 8)), ['tamper@0'])
})

test('a Notification on another endpoint does not hide the Binary Sensor', () => {
  assert.deepEqual(
    categories(binary('Motion', 12, 1), notification('Home Security', 'Motion sensor status', 2)),
    ['motion-sensor@1', 'motion-sensor@2'],
  )
})

test('Water and Tamper are kept next to a Notification of another category', () => {
  assert.deepEqual(categories(binary('Water', 6), MOTION_NOTIFICATION), [
    'leak-sensor@0',
    'motion-sensor@0',
  ])
  assert.deepEqual(categories(binary('Tamper', 8), MOTION_NOTIFICATION), [
    'tamper@0',
    'motion-sensor@0',
  ])
})

test('Any and General Purpose are kept next to a Notification', () => {
  assert.equal(categories(binary('Any', 255), MOTION_NOTIFICATION).length, 2)
  assert.equal(categories(binary('General Purpose', 1), MOTION_NOTIFICATION).length, 2)
})

test('CO2 is kept next to its Notification, which is not mapped', () => {
  assert.deepEqual(categories(binary('CO2', 4), notification('CO2 Alarm', 'Sensor status')), [
    'co2-sensor@0',
  ])
})

test('Tilt exposes nothing', () => {
  assert.deepEqual(categories(binary('Tilt', 11)), [])
})
