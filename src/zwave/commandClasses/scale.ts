import type { ZwaveValue } from '../../types/zwave.ts'

/**
 * zwave-js tells the scale of a value twice: `ccSpecific.scale` (the Z-Wave
 * scale id) and `unit` (its label, "°F", "Lux", "%"). Some values carry only
 * one of the two, so both are read — the id first, being the less ambiguous.
 */
function scaleOf(value: ZwaveValue): { id: number | undefined; unit: string } {
  const id = value.ccSpecific?.scale
  return {
    id: typeof id === 'number' ? id : undefined,
    unit: typeof value.unit === 'string' ? value.unit.trim().toLowerCase() : '',
  }
}

/**
 * Temperature scales are 0 = °C and 1 = °F, for the Multilevel Sensor and the
 * Thermostat Setpoint alike. Unknown means Celsius, what the templates declare.
 */
export function isFahrenheit(value: ZwaveValue): boolean {
  const { id, unit } = scaleOf(value)
  return id === 1 || unit === '°f'
}

/** Illuminance scales are 0 = percentage and 1 = lux. Unknown means lux. */
export function isPercentIlluminance(value: ZwaveValue): boolean {
  const { id, unit } = scaleOf(value)
  return id === 0 || unit === '%'
}
