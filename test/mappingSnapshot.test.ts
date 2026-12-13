import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { DeviceMapper } from '../src/mapping/DeviceMapper.ts'
import type { ZwaveNode } from '../src/types/zwave.ts'

/**
 * Regression snapshot of the mapping, over the `getNodes` dump of a real
 * network. A change made for one device can silently reach the others: here it
 * fails, and the diff of `exampleDevices.json` shows every device it touches.
 *
 * When the change is intended: `npm run test:update-snapshots`, then review
 * that diff and explain it in the pull request. A lost feature or a renamed
 * external id is a regression for the users who already have the device.
 */

const SNAPSHOT = fileURLToPath(new URL('./fixtures/exampleDevices.json', import.meta.url))

const { result: NODES } = JSON.parse(
  readFileSync(new URL('./fixtures/exampleNodes.json', import.meta.url), 'utf8'),
) as { result: ZwaveNode[] }

const mapper = new DeviceMapper((suffix) => `ext:test:${suffix}`)

test('the mapping of a real network matches its snapshot', (t) => {
  t.assert.fileSnapshot(mapper.toDiscoveredDevices(NODES), SNAPSHOT, {
    // The trailing newline is what oxfmt expects of a JSON file.
    serializers: [(devices) => `${JSON.stringify(devices, null, 2)}\n`],
  })
})

test('every published device carries a name, whatever the node reports', () => {
  // The host API rejects the whole batch over a single nameless device, so
  // this is not cosmetic: one unnamed node blanks the Discovery screen.
  for (const device of mapper.toDiscoveredDevices(NODES)) {
    assert.ok(
      typeof device.name === 'string' && device.name.length > 0,
      `${device.external_id} has no name`,
    )
  }
})

test('the broadcast pseudo-node never becomes a device', () => {
  assert.ok(
    NODES.some((node) => node.virtual === true),
    'the fixture must contain a virtual node for this test to mean anything',
  )
  assert.equal(
    mapper.toDiscoveredDevices(NODES).some((device) => device.external_id.endsWith(':255')),
    false,
  )
})
