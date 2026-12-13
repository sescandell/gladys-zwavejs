import { DEVICE_FEATURE_CATEGORIES, DEVICE_FEATURE_TYPES } from '@gladysassistant/integration-sdk'

import { forProducts, QUBINO_FLUSH_PILOT } from '../productKey.ts'
import { OPENING_SENSOR_STATE, STATE } from '../stateValues.ts'
import type { CommandClassModule, FeatureSpec, PropertyNode } from './types.ts'

const booleanState = (raw: unknown): number | null => {
  if (raw === true) {
    return STATE.ON
  }
  if (raw === false) {
    return STATE.OFF
  }
  return null
}

const motionSpec: FeatureSpec = {
  category: DEVICE_FEATURE_CATEGORIES.MOTION_SENSOR,
  type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
  min: 0,
  max: 1,
  read_only: true,
  has_feedback: true,
  keep_history: true,
}

const binaryProperty: PropertyNode = {
  self: {
    expose: [{ name: '', spec: motionSpec }],
    fromZwave: [{ convert: booleanState }],
  },
}

/**
 * A wired input of a module, whatever is wired to it. The Qubino Flush Pilot
 * reports one of its inputs as a Binary Sensor of type "Any": a window
 * contact, a load-shedding signal, a plain switch — the installer decides,
 * and nothing in the node says which. "Motion", the generic reading of "Any",
 * would be wrong on a radiator; "input" claims nothing it does not know.
 */
const inputProperty: PropertyNode = {
  self: {
    expose: [
      {
        name: '',
        spec: {
          category: DEVICE_FEATURE_CATEGORIES.INPUT,
          type: DEVICE_FEATURE_TYPES.INPUT.BINARY,
          min: 0,
          max: 1,
          read_only: true,
          has_feedback: true,
          keep_history: true,
        },
      },
    ],
    fromZwave: [{ convert: booleanState }],
  },
}

/**
 * A door/window contact. A Binary Sensor reports `true` when the door is open,
 * while the Gladys opening state is inverted (OPEN is 0, see
 * `OPENING_SENSOR_STATE`): converting it like the other sensors would show a
 * closed door as open.
 */
const openingProperty: PropertyNode = {
  self: {
    expose: [
      {
        name: '',
        spec: {
          category: DEVICE_FEATURE_CATEGORIES.OPENING_SENSOR,
          type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
          min: 0,
          max: 1,
          read_only: true,
          has_feedback: true,
          keep_history: true,
        },
      },
    ],
    fromZwave: [
      {
        convert: (raw) =>
          raw === true
            ? OPENING_SENSOR_STATE.OPEN
            : raw === false
              ? OPENING_SENSOR_STATE.CLOSE
              : null,
      },
    ],
  },
}

/** Tamper switch: has a category of its own, no refinement needed. */
const tamperProperty: PropertyNode = {
  self: {
    expose: [
      {
        name: '',
        spec: {
          category: DEVICE_FEATURE_CATEGORIES.TAMPER,
          type: DEVICE_FEATURE_TYPES.TAMPER.BINARY,
          min: 0,
          max: 1,
          read_only: true,
          has_feedback: true,
          keep_history: true,
        },
      },
    ],
    fromZwave: [{ convert: booleanState }],
  },
}

/**
 * `sensorType` values of the Binary Sensor command class that map to a more
 * precise Gladys category than the generic motion sensor.
 */
const SENSOR_TYPE_CATEGORIES: Readonly<Record<number, string>> = {
  0x02: DEVICE_FEATURE_CATEGORIES.SMOKE_SENSOR,
  0x03: DEVICE_FEATURE_CATEGORIES.CO_SENSOR,
  0x04: DEVICE_FEATURE_CATEGORIES.CO2_SENSOR,
  0x06: DEVICE_FEATURE_CATEGORIES.LEAK_SENSOR,
  0x0a: DEVICE_FEATURE_CATEGORIES.OPENING_SENSOR,
  0x0c: DEVICE_FEATURE_CATEGORIES.MOTION_SENSOR,
}

/**
 * Binary Sensor (0x30) — a boolean sensor whose real nature (smoke, leak,
 * opening...) is only known from the `ccSpecific.sensorType` metadata.
 */
export const binarySensor: CommandClassModule = {
  id: 48,
  name: 'binary_sensor',
  properties: {
    // Binary Sensor v2 names the property after the sensor type (zwave-js
    // BinarySensorType), so each name needs its entry; `refineCategory` then
    // reads the real nature from `ccSpecific.sensorType`. Tilt would map to a
    // motion sensor, and a window left tilted would then report permanent
    // motion. Heat, Freeze, Aux and Glass break are left out on purpose:
    // Gladys has no binary category that fits them, and a wrong category is
    // worse than no feature.
    any: binaryProperty,
    general_purpose: binaryProperty,
    smoke: binaryProperty,
    co: binaryProperty,
    co2: binaryProperty,
    water: binaryProperty,
    motion: binaryProperty,
    'door/window': openingProperty,
    tamper: tamperProperty,
  },
  byProduct: forProducts(QUBINO_FLUSH_PILOT, { any: inputProperty }),
  refineCategory: (spec, value) => {
    if (spec.category !== DEVICE_FEATURE_CATEGORIES.MOTION_SENSOR) {
      return spec
    }
    const sensorType = value.ccSpecific?.sensorType ?? -1
    const category = SENSOR_TYPE_CATEGORIES[sensorType]
    return category ? { ...spec, category } : spec
  },
}
