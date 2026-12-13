import type { IntegrationConfig } from '@gladysassistant/integration-sdk'

/**
 * Configuration of the integration, mirroring the manifest `config_schema`.
 * `manifest.test.ts` asserts the two stay in sync.
 */
export const DEFAULT_CONFIG = {
  mqtt_url: '',
  mqtt_username: '',
  mqtt_password: '',
  // Z-Wave JS UI's own defaults for the MQTT "Name" and "Prefix" settings, so
  // an installation that never touches these two fields keeps listening where
  // it always did.
  zwave_name: 'zwave-js-ui',
  mqtt_prefix: 'zwave',
} as const

/** Everything needed to open the MQTT connection — and nothing else. */
export interface BrokerSettings {
  readonly url: string
  readonly username: string | undefined
  readonly password: string | undefined
  readonly clientId: string
}

/** The two values that locate Z-Wave JS UI inside the broker's topic tree. */
export interface TopicSettings {
  readonly prefix: string
  readonly gateway: string
}

/**
 * Where Z-Wave JS UI publishes when neither field is customised. Exported as a
 * constant because it is also the historical, frozen behaviour: the defaults
 * of the manifest must keep resolving to exactly this.
 */
export const TOPIC_SETTINGS: TopicSettings = {
  prefix: DEFAULT_CONFIG.mqtt_prefix,
  gateway: `ZWAVE_GATEWAY-${DEFAULT_CONFIG.zwave_name}`,
}

function readString(config: IntegrationConfig, key: keyof typeof DEFAULT_CONFIG): string {
  const value = config[key]
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : DEFAULT_CONFIG[key]
}

/**
 * Read a value VERBATIM. A password may legitimately start or end with a
 * space, and trimming it turns a valid credential into an authentication
 * failure the user cannot diagnose — the field is a secret, so they cannot
 * even look at what was stored.
 */
function readSecret(config: IntegrationConfig, key: keyof typeof DEFAULT_CONFIG): string {
  const value = config[key]
  return typeof value === 'string' && value !== '' ? value : DEFAULT_CONFIG[key]
}

/**
 * Resolve where the MQTT broker is.
 *
 * This indirection is the whole reason `ZwaveJsUiClient` never reads the
 * configuration itself: the day the integration ships its own Mosquitto as a
 * companion sub-container, only this function changes — it will return the
 * private-network address and the credentials generated in /data, and every
 * caller keeps working unchanged.
 */
export function resolveBroker(
  config: IntegrationConfig,
  selector: string,
): BrokerSettings | undefined {
  const url = readString(config, 'mqtt_url')
  if (url === '') {
    return undefined
  }
  const username = readString(config, 'mqtt_username')
  const password = readSecret(config, 'mqtt_password')
  return {
    url,
    username: username === '' ? undefined : username,
    password: password === '' ? undefined : password,
    // A stable, unique client id: two Gladys instances on the same broker must
    // not fight over one session, and reconnecting must reuse the same id.
    clientId: `gladys-${selector}`,
  }
}

/** True when the two configurations would open the same connection. */
export function sameBroker(a: BrokerSettings | undefined, b: BrokerSettings | undefined): boolean {
  if (!a || !b) {
    return a === b
  }
  return a.url === b.url && a.username === b.username && a.password === b.password
}

/**
 * Resolve the topic coordinates from the "Name" and "Prefix" the user set in
 * Z-Wave JS UI. Both are configurable so that this integration can read a
 * Z-Wave JS UI instance whose settings other MQTT consumers depend on, instead
 * of forcing the user to rename them.
 *
 * Both values mirror what Z-Wave JS UI does, or the integration would listen
 * on a topic nobody publishes to, with no error to tell the user why:
 * - the gateway segment is `sanitizeTopic('ZWAVE_GATEWAY-' + name)`
 *   (api/lib/utils.ts, MqttClient._init): every whitespace becomes `_`, then
 *   everything outside `[A-Za-z0-9-_À-ÖØ-öø-ÿ/]` is dropped;
 * - the prefix is used verbatim, with no normalisation upstream, so a leading
 *   slash is a real part of the topic (`/zwave` publishes under `/zwave/...`).
 */
export function resolveTopicSettings(config: IntegrationConfig): TopicSettings {
  const name = readString(config, 'zwave_name')
  return {
    prefix: readString(config, 'mqtt_prefix'),
    gateway: sanitizeTopic(`ZWAVE_GATEWAY-${name}`),
  }
}

/** Port of Z-Wave JS UI's `sanitizeTopic` (without its optional slash removal). */
function sanitizeTopic(value: string): string {
  return value.replace(/\s/g, '_').replace(/[^A-Za-z0-9\-_À-ÖØ-öø-ÿ/]/g, '')
}

/** True when the two settings would subscribe to the same topic tree. */
export function sameTopicSettings(a: TopicSettings, b: TopicSettings): boolean {
  return a.prefix === b.prefix && a.gateway === b.gateway
}
