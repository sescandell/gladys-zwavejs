import { DEVICE_FEATURE_CATEGORIES, DEVICE_FEATURE_TYPES } from '@gladysassistant/integration-sdk'

import { OPENING_SENSOR_STATE, STATE } from '../stateValues.ts'
import type { CommandClassModule, PropertyVariant } from './types.ts'

const ZWAVE_MOTION = {
  IDLE: 0,
  MOTION_DETECTION: 8,
}

const ZWAVE_COVER = {
  IDLE: 0,
  REMOVED: 3,
}

const ZWAVE_OPENING = {
  OPENED: 22,
  CLOSED: 23,
}

/**
 * Notification (0x71) alarm sensor status scale, shared by the Smoke Alarm, CO
 * Alarm and Water Alarm notification types: `0` is idle, `2` is "detected", and
 * `detectedCodes` lists every code read as an alarm. Any other code
 * (unknown or a maintenance event) publishes nothing rather than freezing the
 * feature on a wrong value.
 */
const alarmSensorStatus = (
  category: string,
  detectedCodes: readonly number[] = [2],
): PropertyVariant => ({
  expose: [
    {
      name: '',
      spec: {
        category,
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
      convert: (raw) => {
        if (raw === 0) {
          return STATE.OFF
        }
        if (typeof raw === 'number' && detectedCodes.includes(raw)) {
          return STATE.ON
        }
        return null
      },
    },
  ],
})

/**
 * Notification (0x71) — door/window state, motion, tamper, water leak, and the
 * smoke / CO alarm sensor status. The notification catalog is huge: only what
 * a real device reported is mapped, plus the water leak, whose codes come from
 * the zwave-js definitions — a leak detector speaking nothing but Notification
 * would otherwise stay silent in Gladys.
 */
export const notification: CommandClassModule = {
  id: 113,
  name: 'notification',
  properties: {
    access_control: {
      keys: {
        door_state_simple: {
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
              convert: (raw) => {
                if (raw === ZWAVE_OPENING.OPENED) {
                  return OPENING_SENSOR_STATE.OPEN
                }
                if (raw === ZWAVE_OPENING.CLOSED) {
                  return OPENING_SENSOR_STATE.CLOSE
                }
                return null
              },
            },
          ],
        },
      },
    },
    home_security: {
      keys: {
        // Only the cover: "Tampering, product moved" is an event with no return
        // to idle, so the feature would stay in alarm forever.
        cover_status: {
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
          fromZwave: [
            {
              convert: (raw) => {
                if (raw === ZWAVE_COVER.IDLE) {
                  return STATE.OFF
                }
                if (raw === ZWAVE_COVER.REMOVED) {
                  return STATE.ON
                }
                return null
              },
            },
          ],
        },
        motion_sensor_status: {
          expose: [
            {
              name: '',
              spec: {
                category: DEVICE_FEATURE_CATEGORIES.MOTION_SENSOR,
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
              convert: (raw) => {
                if (raw === ZWAVE_MOTION.IDLE) {
                  return STATE.OFF
                }
                if (raw === ZWAVE_MOTION.MOTION_DETECTION) {
                  return STATE.ON
                }
                return null
              },
            },
          ],
        },
      },
    },
    water_alarm: {
      keys: {
        // 1 is the same leak, from a device that also says where it is.
        sensor_status: alarmSensorStatus(DEVICE_FEATURE_CATEGORIES.LEAK_SENSOR, [1, 2]),
      },
    },
    // Smoke & CO bridges such as the Zooz ZEN55 report the wired detector state
    // through these two notification types (`Sensor status` property key).
    smoke_alarm: {
      keys: {
        sensor_status: alarmSensorStatus(DEVICE_FEATURE_CATEGORIES.SMOKE_SENSOR),
      },
    },
    co_alarm: {
      keys: {
        sensor_status: alarmSensorStatus(DEVICE_FEATURE_CATEGORIES.CO_SENSOR),
      },
    },
  },
}
