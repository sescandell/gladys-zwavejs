import { DEVICE_FEATURE_CATEGORIES, DEVICE_FEATURE_TYPES } from '@gladysassistant/integration-sdk'

import { OPENING_SENSOR_STATE, STATE } from '../stateValues.ts'
import type { CommandClassModule, PropertyVariant } from './types.ts'

const ZWAVE_MOTION = {
  IDLE: 0,
  // 7 (location provided) and 8 are the two flavours of the same event: some
  // sensors report where the motion happened. Missing 7 froze the feature on
  // its previous value, "no motion" included.
  MOTION_DETECTION_LOCATION_PROVIDED: 7,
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
 * Alarm, CO2 Alarm and Water Alarm notification types: `0` is idle, `2` is
 * "detected" and `1` is the same alarm from a device that also says where it
 * is. Any other code (unknown or a maintenance event) publishes nothing rather
 * than freezing the feature on a wrong value.
 */
const alarmSensorStatus = (category: string): PropertyVariant => ({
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
        if (raw === 1 || raw === 2) {
          return STATE.ON
        }
        return null
      },
    },
  ],
})

/**
 * Notification (0x71) — door/window state, motion, tamper, and the smoke / CO /
 * CO2 / water leak alarm sensor status. The notification catalog is huge: only
 * what a real device reported is mapped, plus CO2 and the water leak, whose
 * codes come from the zwave-js definitions — a detector speaking nothing but
 * Notification would otherwise stay silent in Gladys.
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
                if (
                  raw === ZWAVE_MOTION.MOTION_DETECTION ||
                  raw === ZWAVE_MOTION.MOTION_DETECTION_LOCATION_PROVIDED
                ) {
                  return STATE.ON
                }
                return null
              },
            },
          ],
        },
      },
    },
    co2_alarm: {
      keys: {
        sensor_status: alarmSensorStatus(DEVICE_FEATURE_CATEGORIES.CO2_SENSOR),
      },
    },
    water_alarm: {
      keys: {
        sensor_status: alarmSensorStatus(DEVICE_FEATURE_CATEGORIES.LEAK_SENSOR),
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
