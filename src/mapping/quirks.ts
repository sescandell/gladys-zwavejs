import { DEVICE_FEATURE_CATEGORIES } from '@gladysassistant/integration-sdk'

import type { ZwaveNode } from '../types/zwave.ts'
import { productKey } from '../zwave/productKey.ts'
import { clean } from './clean.ts'

/** A mapped feature plus the Z-Wave provenance the quirks reason about. */
export interface MappedFeature<T> {
  readonly feature: T
  readonly commandClass: number
  readonly endpoint: number
  readonly propertyName: string
  /** Gladys category of the feature, once refined; absent where a test does not care. */
  readonly category?: string
}

const COMMAND_CLASS = {
  BINARY_SWITCH: 37,
  MULTILEVEL_SWITCH: 38,
  BINARY_SENSOR: 48,
  NOTIFICATION: 113,
  ALARM_SENSOR: 156,
} as const

/** The root endpoint, which on a multi-endpoint device mirrors the real ones. */
const ROOT_ENDPOINT = 0

/** Devices needing a specific fix, by `productKey`: `<manufacturerId>-<productId>-<productType>`. */
const PRODUCT_ID = {
  FIBARO_FGMS001: '271-4097-2048',
} as const

/** Binary Sensor properties whose Notification counterpart is mapped, with the category both share. */
const BINARY_SENSOR_DUPLICATES: Readonly<Record<string, string>> = {
  motion: DEVICE_FEATURE_CATEGORIES.MOTION_SENSOR,
  'door/window': DEVICE_FEATURE_CATEGORIES.OPENING_SENSOR,
  smoke: DEVICE_FEATURE_CATEGORIES.SMOKE_SENSOR,
  co: DEVICE_FEATURE_CATEGORIES.CO_SENSOR,
  co2: DEVICE_FEATURE_CATEGORIES.CO2_SENSOR,
  water: DEVICE_FEATURE_CATEGORIES.LEAK_SENSOR,
  tamper: DEVICE_FEATURE_CATEGORIES.TAMPER,
}

/**
 * Drop the features that would confuse the user, device by device.
 *
 * Every rule here must come with the reason it exists — this is the file that
 * silently deletes things the user would otherwise see.
 */
export function applyQuirks<T>(
  features: Array<MappedFeature<T>>,
  node: ZwaveNode,
): Array<MappedFeature<T>> {
  let result = features

  // Multilevel Switch: some devices publish an explicit Binary Switch on top
  // of their dimmer, some do not (Qubino vs Fibaro). Since we synthesize a
  // virtual on/off from the Multilevel Switch anyway — and that one stays
  // synchronized with the position — we drop the explicit one rather than
  // show the user two on/off controls that behave differently.
  //
  // Two shapes to tell apart, and only one of them must be filtered:
  //  - the SAME endpoint carries both classes: the Binary Switch duplicates
  //    the dimmer, drop it;
  //  - the root endpoint 0 mirrors the real endpoints, as most multi-endpoint
  //    devices do: its Binary Switch is a duplicate too, drop it;
  //  - two DIFFERENT real endpoints, a dimmer on one and a plain relay on the
  //    other: the relay has no dimmer to be replaced by, keep it or that half
  //    of the device loses its only control.
  const dimmerEndpoints = new Set(
    result.filter((f) => f.commandClass === COMMAND_CLASS.MULTILEVEL_SWITCH).map((f) => f.endpoint),
  )
  const rootMirrorsADimmer = dimmerEndpoints.size > 0 && !dimmerEndpoints.has(ROOT_ENDPOINT)
  result = result.filter(
    (f) =>
      f.commandClass !== COMMAND_CLASS.BINARY_SWITCH ||
      !(dimmerEndpoints.has(f.endpoint) || (rootMirrorsADimmer && f.endpoint === ROOT_ENDPOINT)),
  )

  // Fibaro Motion Sensor FGMS-001: its Alarm Sensor duplicates the motion
  // information without adding anything, and depending on the firmware the
  // motion is reported either as Binary Sensor "General Purpose" or as "Any".
  // When both are present, "General Purpose" is the accurate one.
  if (productKey(node) === PRODUCT_ID.FIBARO_FGMS001) {
    result = result.filter((f) => f.commandClass !== COMMAND_CLASS.ALARM_SENSOR)

    const hasGeneralPurpose = result.some(
      (f) =>
        f.commandClass === COMMAND_CLASS.BINARY_SENSOR &&
        clean(f.propertyName) === 'general_purpose',
    )
    if (hasGeneralPurpose) {
      result = result.filter(
        (f) => !(f.commandClass === COMMAND_CLASS.BINARY_SENSOR && clean(f.propertyName) === 'any'),
      )
    }
  }

  // Binary Sensor v2 duplicating a Notification. Many nodes report the same
  // event through both command classes (a PIR as Notification "Motion sensor
  // status" AND Binary Sensor "Motion"), so exposing both shows the user two
  // features for one fact, which can also disagree for a moment. The
  // Notification is the one that is kept: the Z-Wave specification deprecates
  // Binary Sensor in favor of it.
  //
  // The decision is made on what we actually EXPOSE, never on the node merely
  // supporting the Notification CC: when no Notification feature of that
  // category is there, the Binary Sensor is the only source and stays.
  //
  // The list is explicit on purpose. `Any` and `General Purpose` are NOT in it:
  // they exist since 1.9.0, and a general rule would delete features users
  // already have. Extending the list to a property already exposed would do
  // the same.
  const notificationCategories = new Set(
    result.filter((f) => f.commandClass === COMMAND_CLASS.NOTIFICATION).map(categoryKey),
  )
  result = result.filter(
    (f) =>
      f.commandClass !== COMMAND_CLASS.BINARY_SENSOR ||
      BINARY_SENSOR_DUPLICATES[clean(f.propertyName)] !== f.category ||
      !notificationCategories.has(categoryKey(f)),
  )

  return result
}

const categoryKey = (f: MappedFeature<unknown>): string => `${f.endpoint}:${f.category}`
