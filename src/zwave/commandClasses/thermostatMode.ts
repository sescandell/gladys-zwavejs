import { DEVICE_FEATURE_CATEGORIES, DEVICE_FEATURE_TYPES } from '@gladysassistant/integration-sdk'

import { THERMOSTAT_MODE } from '../stateValues.ts'
import type { ZwaveValue } from '../../types/zwave.ts'
import type { CommandClassModule, FeatureSpec } from './types.ts'
import { writeValue } from './types.ts'

/** Mode values defined by the Z-Wave Thermostat Mode command class. */
const ZWAVE_MODE = {
  OFF: 0,
  HEAT: 1,
  COOL: 2,
  AUTO: 3,
  /**
   * "Energy Save Heat" — heat, but to the eco setpoint. Gladys has no such
   * mode, so it is REPORTED as heating: the thermostat is heating, and that is
   * the part the user must not be misled about. The eco temperature itself
   * stays reachable through the dedicated setpoint feature.
   *
   * The consequence is one-way: selecting "Heating" in Gladys writes the plain
   * heat mode, so a device sitting in energy-save heat leaves it as soon as the
   * user touches the mode.
   */
  ENERGY_SAVE_HEAT: 11,
} as const

/**
 * Narrows the mode range to what the device declares.
 *
 * The Gladys feature model has no list of modes, only `min`/`max`, and the UI
 * offers Off and Heating always, Cooling when `max` >= 2 and Auto when
 * `max` >= 3. So only a contiguous prefix can be expressed: a device that
 * declares Auto keeps all four (Cooling cannot be hidden below it), one with
 * Cool but no Auto stops at Cooling, anything else stops at Heating.
 *
 * Without declared states — a node not interviewed yet, or a dump that carries
 * none — the full range is kept: that was the behavior before, and hiding a
 * mode on missing information would take a working one away from the user.
 * `max` is a feature bound, not part of the external id, so a device already
 * migrated keeps its feature and its history; only the bound moves.
 */
function narrowModes(spec: FeatureSpec, value: ZwaveValue): FeatureSpec {
  const declared = new Set(
    (value.states ?? []).flatMap((state) =>
      typeof state?.value === 'number' ? [state.value] : [],
    ),
  )
  const known = [
    ZWAVE_MODE.OFF,
    ZWAVE_MODE.HEAT,
    ZWAVE_MODE.ENERGY_SAVE_HEAT,
    ZWAVE_MODE.COOL,
    ZWAVE_MODE.AUTO,
  ]
  if (!known.some((mode) => declared.has(mode))) {
    return spec
  }
  if (declared.has(ZWAVE_MODE.AUTO)) {
    return spec
  }
  const max = declared.has(ZWAVE_MODE.COOL) ? THERMOSTAT_MODE.COOLING : THERMOSTAT_MODE.HEATING
  return { ...spec, max }
}

/** Thermostat Mode (0x40) — what the thermostat is asked to do. */
export const thermostatMode: CommandClassModule = {
  id: 64,
  name: 'thermostat_mode',
  refineCategory: narrowModes,
  properties: {
    mode: {
      self: {
        expose: [
          {
            name: '',
            spec: {
              category: DEVICE_FEATURE_CATEGORIES.THERMOSTAT,
              type: DEVICE_FEATURE_TYPES.THERMOSTAT.MODE,
              min: THERMOSTAT_MODE.OFF,
              // The bound is what the Gladys UI uses to decide which modes to
              // offer. Off and Heating are always shown; Cooling and Auto only
              // up to `max`. This is the fallback when the device declares no
              // modes; `narrowModes` lowers it otherwise.
              max: THERMOSTAT_MODE.AUTO,
              read_only: false,
              has_feedback: false,
              keep_history: true,
            },
          },
        ],
        fromZwave: [
          {
            convert: (raw) => {
              switch (raw) {
                case ZWAVE_MODE.OFF:
                  return THERMOSTAT_MODE.OFF
                case ZWAVE_MODE.HEAT:
                case ZWAVE_MODE.ENERGY_SAVE_HEAT:
                  return THERMOSTAT_MODE.HEATING
                case ZWAVE_MODE.COOL:
                  return THERMOSTAT_MODE.COOLING
                case ZWAVE_MODE.AUTO:
                  return THERMOSTAT_MODE.AUTO
                default:
                  return null
              }
            },
          },
        ],
        toZwave: {
          '': (value) => {
            switch (value) {
              case THERMOSTAT_MODE.OFF:
                return writeValue('mode', ZWAVE_MODE.OFF)
              case THERMOSTAT_MODE.COOLING:
                return writeValue('mode', ZWAVE_MODE.COOL)
              case THERMOSTAT_MODE.AUTO:
                return writeValue('mode', ZWAVE_MODE.AUTO)
              default:
                return writeValue('mode', ZWAVE_MODE.HEAT)
            }
          },
        },
      },
    },
  },
}
