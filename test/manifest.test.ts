import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { DEFAULT_CONFIG } from '../src/config.ts'

/**
 * The manifest is the whole user interface of an external integration: there
 * is no front-end code to keep in sync, only this file. These tests assert the
 * invariants the store validator cannot check — that the form the user fills
 * in and the configuration the code reads describe the same thing.
 */

interface ConfigField {
  key: string
  type: string
  label?: Record<string, string>
  description?: Record<string, string>
  default?: unknown
  required?: boolean
  placeholder?: unknown
  links?: Array<{ url: string; label: Record<string, string> }>
}

const manifest = JSON.parse(
  readFileSync(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
) as {
  version: string
  docker_image: string
  config_schema: ConfigField[]
  actions: Array<{
    key: string
    label: Record<string, string>
    timeout_seconds?: number
  }>
  gladys_version: string
  categories: string[]
  keywords: string[]
}

const packageJson = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as { version: string }

const fields = manifest.config_schema
const valueFields = fields.filter((field) => field.type !== 'section')

test('every configuration key the code reads exists in the manifest', () => {
  const declared = new Set(valueFields.map((field) => field.key))
  for (const key of Object.keys(DEFAULT_CONFIG)) {
    assert.ok(declared.has(key), `${key} is read by the code but absent from config_schema`)
  }
})

test('every configuration key the manifest declares is known to the code', () => {
  for (const field of valueFields) {
    assert.ok(field.key in DEFAULT_CONFIG, `${field.key} is in the form but ignored by the code`)
  }
})

test('the manifest defaults are the defaults the code falls back to', () => {
  // A mismatch here means the form shows one value and the integration uses
  // another — the kind of bug that only surfaces on someone else's setup.
  for (const field of valueFields) {
    const codeDefault = DEFAULT_CONFIG[field.key as keyof typeof DEFAULT_CONFIG]
    if (field.default === undefined) {
      assert.equal(
        codeDefault,
        '',
        `${field.key} has no manifest default, the code must fall back to ''`,
      )
    } else {
      assert.equal(field.default, codeDefault, `${field.key} default`)
    }
  }
})

test('the MQTT password is a secret, never a plain string', () => {
  // `secret` is what keeps the value out of every response served to the
  // frontend; a plain string would be readable by any admin session.
  const password = fields.find((field) => field.key === 'mqtt_password')
  assert.equal(password?.type, 'secret')
})

test('section blocks stay presentational', () => {
  for (const field of fields.filter((entry) => entry.type === 'section')) {
    assert.equal(field.required, undefined, `${field.key} must not be required`)
    assert.equal(field.default, undefined, `${field.key} must not have a default`)
    assert.ok(field.label?.en, `${field.key} needs an English label`)
    assert.ok(!(field.key in DEFAULT_CONFIG), `${field.key} stores no value`)
    for (const link of field.links ?? []) {
      assert.ok(link.url.startsWith('https://'), `${link.url} must be https`)
    }
  }
})

test('every field and action is translated in English and French', () => {
  for (const field of fields) {
    assert.ok(field.label?.en && field.label?.fr, `${field.key} label`)
  }
  for (const action of manifest.actions) {
    assert.ok(action.label.en && action.label.fr, `${action.key} label`)
  }
})

test('every declared action has a handler wired in the entry point', () => {
  const entryPoint = readFileSync(new URL('../index.ts', import.meta.url), 'utf8')
  for (const action of manifest.actions) {
    assert.match(
      entryPoint,
      new RegExp(`onAction\\('${action.key}'`),
      `${action.key} has no handler`,
    )
  }
})

test('the manifest version and the package version stay in lockstep', () => {
  // The release workflow bumps both; the indexer serves the manifest one.
  assert.equal(manifest.version, packageJson.version)
  assert.ok(
    manifest.docker_image.endsWith(`:${manifest.version}`),
    'docker_image must be tagged with the manifest version',
  )
})

test('the catalog finds it: Protocols section and search keywords', () => {
  // The catalog search ignores case and accents but not the hyphen: "zwave"
  // must reach "Z-Wave JS UI", not only the deprecated built-in integration.
  assert.deepEqual(manifest.categories, ['protocols'])
  assert.ok(manifest.keywords.includes('zwave'))
  assert.ok(manifest.keywords.length >= 1 && manifest.keywords.length <= 10)
  const terms = manifest.keywords.map((term) => term.trim().toLowerCase())
  assert.equal(new Set(terms).size, terms.length, 'keywords must be unique')
  for (const term of terms) {
    assert.ok(
      term.length >= 2 && term.length <= 30,
      `keyword "${term}" must hold 2 to 30 characters`,
    )
  }
})

test('keywords need Gladys >= 5.3.0 (older cores reject the field)', () => {
  const match = manifest.gladys_version.match(/>=\s*(\d+)\.(\d+)/)
  assert.ok(match, 'gladys_version must declare a minimum version')
  const major = Number(match[1])
  const minor = Number(match[2])
  assert.ok(major > 5 || (major === 5 && minor >= 3), `got "${manifest.gladys_version}"`)
})

test('the setup text only asks for the settings the code uses', () => {
  // The integration reads getNodes and the node events, nothing else: asking
  // the user to change other Z-Wave JS UI settings risks breaking the other
  // MQTT consumers that depend on them.
  const setup = fields.find((field) => field.key === 'zwavejs_ui_setup')
  for (const text of Object.values(setup?.description ?? {})) {
    assert.match(text, /Send Z-Wave events/)
    assert.doesNotMatch(text, /Payload type|Include Node info|Publish node details|Topic type/i)
  }
})

test('Name and Prefix default to the Z-Wave JS UI defaults', () => {
  assert.equal(fields.find((f) => f.key === 'zwave_name')?.default, 'zwave-js-ui')
  assert.equal(fields.find((f) => f.key === 'mqtt_prefix')?.default, 'zwave')
})
