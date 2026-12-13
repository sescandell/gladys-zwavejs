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
 * Narrows the offered modes to what the device declares in the `states` of its
 * `mode` value.
 *
 * The exact list goes in `supported_options`, which the Gladys UI and HomeKit
 * read first (from Gladys 5.3.0, our minimum) and which the core upserts
 * silently on a device that already exists. It is a feature attribute, not
 * part of the external id, so an installed device keeps its feature and history.
 *
 * "Energy Save Heat" counts as Heating: the device reports as heating, and
 * without that option the UI would show no mode selected. Commanding Heating
 * writes plain heat (1), so a device that declares ONLY energy save heat and
 * not heat would be offered a button it ignores — such a device is not
 * expected, and the command is resolved from the external id alone, without the
 * node, so it cannot be redirected.
 *
 * `max` is also lowered to the highest declared mode. The UI no longer needs
 * it when options exist, but it stays coherent with them for any reader that
 * falls back on the range (a core older than the option list, a consumer that
 * ignores options).
 *
 * No declared modes, or none Gladys knows: no options and the full range, as
 * before. A node can be republished before its interview ends, and a feature
 * published without `supported_options` leaves the stored ones untouched, so
 * a partial publication never wipes a good list.
 */
function narrowModes(spec: FeatureSpec, value: ZwaveValue): FeatureSpec {
  const declared = new Set(
    (value.states ?? []).flatMap((state) =>
      typeof state?.value === 'number' ? [state.value] : [],
    ),
  )
  const offered = [
    { value: THERMOSTAT_MODE.OFF, label: 'Off', has: declared.has(ZWAVE_MODE.OFF) },
    {
      value: THERMOSTAT_MODE.HEATING,
      label: 'Heating',
      has: declared.has(ZWAVE_MODE.HEAT) || declared.has(ZWAVE_MODE.ENERGY_SAVE_HEAT),
    },
    { value: THERMOSTAT_MODE.COOLING, label: 'Cooling', has: declared.has(ZWAVE_MODE.COOL) },
    { value: THERMOSTAT_MODE.AUTO, label: 'Auto', has: declared.has(ZWAVE_MODE.AUTO) },
  ].filter((mode) => mode.has)
  if (offered.length === 0) {
    return spec
  }
  return {
    ...spec,
    max: Math.max(...offered.map((mode) => mode.value)),
    supported_options: offered.map((mode, index) => ({
      value: mode.value,
      label: mode.label,
      sort_order: index,
    })),
  }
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
              // Full range, used when the device declares no mode: the UI then
              // offers Off and Heating, plus Cooling and Auto up to `max`.
              // `narrowModes` replaces it with exact `supported_options`.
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
