#!/usr/bin/env node
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const CHANNELS = Object.freeze({
  // 0.9.0 起插件只声明支持 0.3.x：0.2.3-alpha.4 通道已不在 engines.dsh 范围内。
  rc: { version: '0.3.0-rc.1', variable: 'DSH_RC_RUNTIME' },
})
// dsh-session-store 是运行时导入（appendPluginRecord 与 Session 类），必须一起校验。
const PACKAGES = ['@deepseek-ai/dsh-llm', '@deepseek-ai/dsh-session', '@deepseek-ai/dsh-session-store', '@deepseek-ai/dsh-tools']
const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PLUGIN = JSON.parse(readFileSync(join(PLUGIN_ROOT, 'package.json'), 'utf8'))
const help = `Whale Pod reproducible release checks

Usage:
  node tools/release-check.mjs
  node tools/release-check.mjs --channel rc --runtime /path/to/node_modules/@deepseek-ai/dsh/lib/bin.js
  node tools/release-check.mjs --channel alpha --runtime /path/to/node_modules/@deepseek-ai/dsh/lib/bin.js --browser
  node tools/release-check.mjs --strict
  DSH_RC_RUNTIME=/path/to/rc/node_modules/@deepseek-ai/dsh/lib/bin.js DSH_ALPHA_RUNTIME=/path/to/alpha/node_modules/@deepseek-ai/dsh/lib/bin.js node tools/release-check.mjs

Options:
  --channel rc|alpha   Check one host channel (default: both, when their env vars exist)
  --runtime FILE       Host entry inside the DSH package (e.g. .../node_modules/@deepseek-ai/dsh/lib/bin.js)
  --browser            Also run real Edge cases (equivalent to SWARM_PREVIEW_BROWSER_TEST=1)
  --strict             Release gate: a supported channel without a runtime is a failure, not a SKIP
  -h, --help           Show this help

Without a runtime, the channel is explicitly SKIP, never PASS. The default command still
validates package.json against package-lock.json and performs no installation or network access.
`

export function parseArgs(argv) {
  const options = { channel: null, runtime: null, browser: false, strict: false, help: false }
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]
    if (arg === '-h' || arg === '--help') options.help = true
    else if (arg === '--browser') options.browser = true
    else if (arg === '--strict') options.strict = true
    else if (arg === '--channel' || arg === '--runtime') {
      const value = argv[++index]
      if (!value || value.startsWith('--')) throw new Error(`${arg} requires a value.`)
      if (arg === '--channel') {
        if (!Object.hasOwn(CHANNELS, value)) throw new Error('--channel must be rc.')
        options.channel = value
      } else options.runtime = value
    } else throw new Error(`Unknown option: ${arg}`)
  }
  if (options.runtime && !options.channel) throw new Error('--runtime requires --channel rc or --channel alpha.')
  return options
}

export function checkLockfile(root = PLUGIN_ROOT) {
  const manifest = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
  const lock = JSON.parse(readFileSync(resolve(root, 'package-lock.json'), 'utf8'))
  assert.equal(lock.lockfileVersion, 3, 'npm lockfileVersion must be 3.')
  assert.equal(lock.name, manifest.name)
  assert.equal(lock.version, manifest.version)
  const lockedRoot = lock.packages?.['']
  assert.ok(lockedRoot, 'package-lock.json is missing its root package.')
  for (const field of ['name', 'version', 'dependencies', 'devDependencies', 'peerDependencies', 'peerDependenciesMeta', 'engines']) {
    assert.deepEqual(lockedRoot[field], manifest[field], `package-lock.json root ${field} is stale.`)
  }
  console.log(`PASS lockfile: ${manifest.name}@${manifest.version}, lockfileVersion 3, manifest fields synchronized.`)
}

/** Nearest package.json name above a file, so a plugin source entry is refused. */
function nearestPackage(entry) {
  let directory = dirname(entry)
  for (;;) {
    const manifest = join(directory, 'package.json')
    if (existsSync(manifest)) {
      return JSON.parse(readFileSync(manifest, 'utf8'))
    }
    const parent = dirname(directory)
    if (parent === directory) return null
    directory = parent
  }
}

function isPluginDependency(filename) {
  const location = relative(join(PLUGIN_ROOT, 'node_modules'), filename)
  return Boolean(location) && !location.startsWith('..') && !isAbsolute(location)
}

/**
 * Read the three DSH package versions as resolved from a Host entry.
 *
 * Resolving from an arbitrary file only proves that *some* node_modules is reachable; a plugin
 * checkout ships these packages as devDependencies, so its own index.js used to print
 * "runtime identity: PASS" (v0.7.11 评审 P2). Both the plugin source entry and packages served
 * from the plugin tree are refused; the caller must pass an extracted Host entry.
 */
export function packageVersions(runtimeEntry, packages = PACKAGES) {
  const absolute = resolve(runtimeEntry)
  if (!existsSync(absolute)) throw new Error(`DSH runtime entry does not exist: ${absolute}`)
  const owner = nearestPackage(absolute)
  if (owner?.name === PLUGIN.name) {
    throw new Error(`${absolute} belongs to the plugin source (${owner.name}); pass the extracted DSH Host entry `
      + '(for example <unpacked>/node_modules/@deepseek-ai/dsh/lib/bin.js) instead.')
  }
  const require = createRequire(absolute)
  const versions = {}
  for (const name of packages) {
    const manifestPath = require.resolve(`${name}/package.json`)
    if (isPluginDependency(manifestPath)) {
      throw new Error(`${name} resolves to ${manifestPath}, inside this plugin's own node_modules. `
        + 'That is a development dependency, not the Host package; pass the extracted DSH Host entry.')
    }
    versions[name] = JSON.parse(readFileSync(manifestPath, 'utf8')).version
  }
  return versions
}

export function verifyChannel(channel, runtimeEntry, strict = false) {
  // Lockfile-only diagnostics also work in a clean archive before npm ci.
  const semver = createRequire(import.meta.url)('semver')
  const expected = CHANNELS[channel].version
  const absolute = resolve(runtimeEntry)
  const packages = [...PACKAGES, '@deepseek-ai/cordis', '@deepseek-ai/schemastery']
  const versions = packageVersions(absolute, packages)
  const owner = nearestPackage(absolute)
  if (strict) {
    assert.equal(owner?.name, '@deepseek-ai/dsh', 'strict mode requires an entry inside the DSH Host package.')
    assert.equal(owner.version, expected, 'Host package does not match the requested channel.')
    assert.ok(owner.engines?.node && semver.satisfies(process.versions.node, owner.engines.node),
      `Host requires Node ${owner.engines?.node}; running ${process.versions.node}.`)
  }
  for (const [name, actual] of Object.entries(versions)) {
    const required = name.startsWith('@deepseek-ai/dsh-') ? expected : PLUGIN.peerDependencies[name]
    assert.ok(semver.satisfies(actual, required), `${channel} resolves ${name}@${actual}; expected ${required}.`)
  }
  return versions
}

function runChannel(channel, runtimeEntry, browser, strict) {
  const absolute = resolve(runtimeEntry)
  const versions = verifyChannel(channel, absolute, strict)
  console.log(`PASS ${channel} dependency identity: ${Object.entries(versions).map(([name, version]) => name + '@' + version).join(', ')}`)
  const npmCli = process.env.npm_execpath
  const command = npmCli ? process.execPath : process.platform === 'win32' ? 'npm.cmd' : 'npm'
  const args = npmCli ? [npmCli, 'test'] : ['test']
  const env = {
    ...process.env,
    DSH_RUNTIME_ENTRY: absolute,
    ...(browser && { SWARM_PREVIEW_BROWSER_TEST: '1' }),
  }
  delete env.DSH_ASAR
  const result = spawnSync(command, args, { cwd: PLUGIN_ROOT, stdio: 'inherit', env, shell: !npmCli && process.platform === 'win32' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`${channel} npm test failed with exit code ${result.status}.`)
  console.log(`PASS ${channel} npm test${browser ? ' (including real Edge)' : ''}.`)
}

async function main(argv) {
  const options = parseArgs(argv)
  if (options.help) { console.log(help); return }
  checkLockfile()
  const selected = options.channel ? [options.channel] : Object.keys(CHANNELS)
  let passed = 0
  let skipped = 0
  for (const channel of selected) {
    const runtime = options.runtime || process.env[CHANNELS[channel].variable]
      || (options.channel && process.env.DSH_RUNTIME_ENTRY)
    if (!runtime) {
      skipped++
      console.log(`SKIP ${channel}: provide ${CHANNELS[channel].variable}=/path/to/${channel}/node_modules/@deepseek-ai/dsh/lib/bin.js; this channel was not tested.`)
      continue
    }
    runChannel(channel, runtime, options.browser, options.strict)
    passed++
  }
  const scope = options.channel
    ? `${options.channel} single-channel check complete; the full RC/Alpha matrix was not requested.`
    : skipped ? 'host matrix is INCOMPLETE.' : 'host matrix is complete.'
  if (options.strict && skipped) {
    throw new Error(`strict release mode: ${skipped} supported channel(s) were not tested. `
      + `Provide ${Object.values(CHANNELS).map(channel => channel.variable).join(' / ')} or narrow the supported versions.`)
  }
  console.log(`RESULT: ${passed} channel(s) passed, ${skipped} skipped. ${scope}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(error => {
    console.error(`FAIL release check: ${error.message}`)
    process.exitCode = 1
  })
}
