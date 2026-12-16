import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import vm from 'node:vm'
import { avatarSvg, monitorAvatarSvg, userAvatarSvg } from '../lib/avatar.js'

const clientUrl = new URL('../lib/client.js', import.meta.url)
const clientPath = fileURLToPath(clientUrl)
const source = readFileSync(clientUrl, 'utf8')

const startMarker = '// __AGY_PURE_START__'
const endMarker = '// __AGY_PURE_END__'
const start = source.indexOf(startMarker)
const end = source.indexOf(endMarker)
assert.ok(start >= 0 && end > start, 'pure-function markers must exist')

const pureContext = vm.createContext({ PACKAGE: '@tigaly/dsh-whale-pod', SERVICE: 'dsh-whale-pod', URL, crypto: globalThis.crypto })
vm.runInContext(`${source.slice(start + startMarker.length, end)}\nglobalThis.pureApi = { runningDockState, readSessionProjection }`, pureContext, { filename: 'running-dock-pure.js' })
const pure = pureContext.pureApi

function createDockHarness(options = {}) {
  let hooks = [], cursor = 0, pendingEffects = []
  const depsChanged = (a, b) => !a || !b || a.length !== b.length || a.some((value, index) => !Object.is(value, b[index]))
  const React = {
    Fragment: 'fragment',
    useState(initial) {
      const index = cursor++
      if (!hooks[index]) hooks[index] = { value: typeof initial === 'function' ? initial() : initial }
      const cell = hooks[index]
      return [cell.value, next => { cell.value = typeof next === 'function' ? next(cell.value) : next }]
    },
    useRef(initial) { const index = cursor++; if (!hooks[index]) hooks[index] = { value: { current: initial } }; return hooks[index].value },
    useEffect(create, deps) {
      const index = cursor++, previous = hooks[index]
      if (!previous || depsChanged(previous.deps, deps)) pendingEffects.push({ index, create, deps })
    },
    useMemo(create, deps) {
      const index = cursor++, previous = hooks[index]
      if (!previous || depsChanged(previous.deps, deps)) hooks[index] = { deps, value: create() }
      return hooks[index].value
    },
    useCallback(callback, deps) { return React.useMemo(() => callback, deps) },
    useId() { const index = cursor++; if (!hooks[index]) hooks[index] = { value: 'dock-test' }; return hooks[index].value },
    createElement: (type, props, ...children) => ({ type, props: { ...(props ?? {}), children: children.flat(Infinity) } }),
  }

  let client
  const sandbox = {
    URL,
    console,
    crypto: globalThis.crypto,
    setTimeout,
    clearTimeout,
    ...(options.document ? { document: options.document } : {}),
    ...(options.MutationObserver ? { MutationObserver: options.MutationObserver } : {}),
    window: {
      __ModuleLoader__: {
        load({ factory }) {
          client = factory(id => {
            if (id === 'react') return React
            if (id === 'react-dom' && options.reactDom) return options.reactDom
            throw new Error(`Unexpected module: ${id}`)
          })
        },
      },
    },
  }
  vm.runInNewContext(source, sandbox, { filename: clientPath })

  const registrations = []
  const resourceCalls = []
  const sessionCalls = []
  const tabCalls = []
  const serviceOf = name => {
    if (name === 'sidebarRightTabs') {
      if (options.hasSubagentTab === false) return { get: () => undefined }
      return { get: kind => kind === 'subagentchat' ? { id: '@deepseek-ai/dsh-client-ui-subagent', kind: 'subagentchat' } : undefined }
    }
    if (name === 'sidebarRight') {
      if (options.openResource === false) return { mounted: { getSnapshot: () => options.onScreen } }
      return {
        mounted: { getSnapshot: () => options.onScreen },
        openResource(address, opts) {
          if (options.throwOpenResource) throw new Error('sidebarRight: no session surface is mounted')
          resourceCalls.push([address, opts ? JSON.parse(JSON.stringify(opts)) : opts])
        },
        openTab(kind) { tabCalls.push(kind) },
      }
    }
    if (name === 'uiWorkspace') {
      return {
        openSession(target) { sessionCalls.push(JSON.parse(JSON.stringify(target))) },
      }
    }
    if (name === 'sessions') return options.sessions
    return null
  }

  const ctx = {
    effect(callback) { return callback() },
    locale: {
      register() {},
      bind() {
        return (key, vars = {}) => {
          let value = key
          for (const [k, v] of Object.entries(vars)) value += `:${k}=${v}`
          return value
        }
      },
    },
    slots: {
      inject(name, register) { registrations.push({ name, ...register() }) },
      register(descriptor, component) { return { descriptor, component } },
    },
    remote: options.remote ?? { $mount: async () => ({}) },
    get: serviceOf,
  }
  client.apply(ctx)

  const dockEntry = registrations.find(item => item.name === 'conversation.input.dock')
  assert.ok(dockEntry, 'conversation.input.dock entry must be registered')
  const injectedProps = dockEntry.descriptor.inject()

  const render = (props = {}, reset = false) => {
    if (reset) { for (const hook of hooks) hook?.cleanup?.(); hooks = [] }
    cursor = 0; pendingEffects = []
    const tree = dockEntry.component({ ...injectedProps, ...props })
    for (const effect of pendingEffects) {
      hooks[effect.index]?.cleanup?.()
      hooks[effect.index] = { deps: effect.deps, cleanup: effect.create() }
    }
    return tree
  }
  const findAll = (node, predicate, found = []) => {
    if (node === null || node === undefined || typeof node !== 'object') return found
    if (Array.isArray(node)) { for (const child of node) findAll(child, predicate, found); return found }
    if (predicate(node)) found.push(node)
    findAll(node.props?.children, predicate, found)
    return found
  }
  return { render, findAll, dockEntry, resourceCalls, sessionCalls, tabCalls }
}

function sampleBoard(overrides = {}) {
  return {
    id: 'board-1',
    title: 'Implement feature',
    objective: 'Implement and verify feature',
    phase: 'active',
    members: [
      { id: 'root', name: 'coordinator', role: 'coordinator', state: 'working', brief: '' },
      { id: 'mon', name: 'monitor', role: 'monitor', state: 'waiting', brief: '' },
      { id: 'c1', name: 'core-engine', displayName: 'Core Engine', role: 'worker', state: 'working', started: true, brief: 'Build core logic' },
      { id: 'c2', name: 'ui-renderer', role: 'worker', state: 'working', started: true, brief: 'Render UI' },
      { id: 'c3', name: 'qa-guard', role: 'verifier', state: 'paused', started: true, brief: 'Verify tests' },
      { id: 'c4', name: 'docs-writer', role: 'worker', state: 'waiting', started: false, brief: 'Write docs' },
      { id: 'c5', name: 'retired-one', role: 'worker', state: 'killed', started: true, brief: 'Done' },
    ],
    posts: [],
    ...overrides,
  }
}

test('runningDockState filters children, sorts working > paused > started, and controls shimmer', () => {
  assert.equal(pure.runningDockState(null), null)
  assert.equal(pure.runningDockState(sampleBoard({ phase: 'complete' })), null)
  assert.equal(pure.runningDockState(sampleBoard({ phase: 'stopped' })), null)
  assert.equal(pure.runningDockState(sampleBoard({
    members: [{ id: 'root', name: 'coordinator', role: 'coordinator', state: 'working' }],
  })), null)
  assert.equal(pure.runningDockState(sampleBoard({
    members: [{ id: 'w1', name: 'w1', role: 'worker', state: 'waiting', started: false }],
  })), null)

  const state = pure.runningDockState(sampleBoard())
  assert.ok(state)
  assert.equal(state.shimmer, true)
  assert.equal(state.running.length, 2)
  assert.equal(state.paused.length, 1)
  assert.deepEqual(Array.from(state.members, m => m.name), ['core-engine', 'ui-renderer', 'qa-guard', 'docs-writer'])

  const idleStarted = pure.runningDockState(sampleBoard({
    members: [{ id: 'w1', name: 'w1', role: 'worker', state: 'waiting', started: true }],
  }))
  assert.ok(idleStarted)
  assert.equal(idleStarted.shimmer, false)
  assert.equal(idleStarted.running.length, 0)
  assert.equal(idleStarted.openable.length, 1)
})

test('RunningSubagentsDock hides when inactive or inside subagent session, and shimmers while working', () => {
  const ui = createDockHarness()
  assert.equal(ui.render({ session: { sessionId: 'root-1' }, useProjection: () => null }, true), null)
  assert.equal(ui.render({ session: { sessionId: 'root-1' }, useProjection: () => sampleBoard({ phase: 'complete' }) }, true), null)
  assert.equal(ui.render({ session: { sessionId: 'child-1', subagent: true }, useProjection: () => sampleBoard() }, true), null)
  assert.equal(ui.render({
    sessionId: 'child-2',
    useSession: sel => sel({ subagent: true }),
    useProjection: () => sampleBoard(),
  }, true), null)

  const tree = ui.render({ session: { sessionId: 'root-1' }, useProjection: () => sampleBoard() }, true)
  assert.ok(tree)
  assert.match(tree.props.className, /agy-running-dock/)
  assert.equal(tree.props['data-placement'], 'dock')
  assert.equal(tree.props['data-running'], 2)
  assert.equal(tree.props['data-expanded'], 'false')

  const trigger = ui.findAll(tree, node => typeof node.props?.className === 'string' && node.props.className.includes('agy-running-dock-trigger'))[0]
  assert.ok(trigger)
  assert.match(trigger.props.className, /is-running/)
  assert.equal(trigger.props['aria-expanded'], false)
  const labelNode = ui.findAll(trigger, node => node.props?.className === 'agy-running-dock-label')[0]
  const baseLabel = ui.findAll(labelNode, node => node.props?.className === 'agy-running-dock-label-base')[0]
  assert.equal(baseLabel.props.children[0], 'dock.running:count=2')
  const shimmerWrap = ui.findAll(labelNode, node => node.props?.className === 'agy-running-dock-label-shimmer')[0]
  const shimmerSweep = ui.findAll(labelNode, node => node.props?.className === 'agy-running-dock-label-sweep')[0]
  const shimmerHighlight = ui.findAll(labelNode, node => node.props?.className === 'agy-running-dock-label-highlight')[0]
  assert.ok(shimmerWrap)
  assert.equal(shimmerWrap.props['aria-hidden'], true)
  assert.ok(shimmerSweep)
  assert.equal(shimmerHighlight.props.children[0], 'dock.running:count=2')

  const idleBoard = sampleBoard({
    members: [{ id: 'w1', name: 'w1', role: 'worker', state: 'waiting', started: true }],
  })
  const idleTree = ui.render({ session: { sessionId: 'root-1' }, useProjection: () => idleBoard }, true)
  assert.ok(idleTree)
  assert.equal(ui.findAll(idleTree, node => node.props?.className === 'agy-running-dock-shimmer').length, 0)
  assert.equal(ui.findAll(idleTree, node => node.props?.className === 'agy-running-dock-label-shimmer').length, 0)
  assert.equal(ui.findAll(idleTree, node => node.props?.className === 'agy-running-dock-label-base')[0].props.children[0], 'dock.active:count=1')
})

test('RunningSubagentsDock expands, collapses on Escape, and jumps to subagentchat or main view', () => {
  const ui = createDockHarness({ onScreen: 'root-1' })
  const board = sampleBoard()
  let tree = ui.render({ session: { sessionId: 'root-1' }, useProjection: () => board }, true)
  const trigger = ui.findAll(tree, node => typeof node.props?.className === 'string' && node.props.className.includes('agy-running-dock-trigger'))[0]
  trigger.props.onClick()

  tree = ui.render({ session: { sessionId: 'root-1' }, useProjection: () => board })
  assert.equal(tree.props['data-expanded'], 'true')
  const items = ui.findAll(tree, node => node.props?.className === 'agy-running-dock-item')
  assert.equal(items.length, 4)

  // Started member opens right-sidebar subagentchat resource tab
  items[0].props.onClick()
  assert.deepEqual(ui.resourceCalls, [
    ['dsh-resource://subagentchat/session/c1?parent=root-1&mode=continuable', { kind: 'subagentchat' }],
  ])
  assert.deepEqual(ui.sessionCalls, [])

  // Secondary button opens in main view
  const mainButtons = ui.findAll(tree, node => node.props?.className === 'agy-running-dock-mainbtn')
  assert.equal(mainButtons.length, 3)
  mainButtons[1].props.onClick()
  assert.deepEqual(ui.sessionCalls, [{ parentSessionId: 'root-1', childSessionId: 'c2', mode: 'continuable' }])

  // Unstarted member stays disabled and does not trigger navigation
  const unstarted = items.find(node => node.props['data-member'] === 'docs-writer')
  assert.equal(unstarted.props['aria-disabled'], true)
  unstarted.props.onClick()
  assert.equal(ui.resourceCalls.length, 1)
  assert.equal(ui.sessionCalls.length, 1)

  // Escape collapses the expanded panel
  tree.props.onKeyDown({ key: 'Escape', stopPropagation() {} })
  tree = ui.render({ session: { sessionId: 'root-1' }, useProjection: () => board })
  assert.equal(tree.props['data-expanded'], 'false')
})

test('RunningSubagentsDock falls back to uiWorkspace.openSession and subscribes via sessions store', () => {
  const board = sampleBoard()
  const faceListeners = new Set()
  const listListeners = new Set()
  let current = board
  const sessions = {
    binding(id) {
      if (id !== 'root-2') return undefined
      return {
        session: {
          projections: {
            faceOf: key => key === 'agySwarm' ? {
              getSnapshot: () => current,
              subscribe(listener) { faceListeners.add(listener); return () => faceListeners.delete(listener) },
            } : undefined,
          },
        },
      }
    },
    list: {
      getSnapshot: () => ({ projectionsBySession: {} }),
      subscribe(listener) { listListeners.add(listener); return () => listListeners.delete(listener) },
    },
  }

  const ui = createDockHarness({ throwOpenResource: true, sessions })
  let tree = ui.render({ session: { sessionId: 'root-2' } }, true)
  assert.ok(tree, 'reads agySwarm projection from sessions store when useProjection is omitted')
  assert.equal(faceListeners.size, 1)

  const trigger = ui.findAll(tree, node => typeof node.props?.className === 'string' && node.props.className.includes('agy-running-dock-trigger'))[0]
  trigger.props.onClick()
  tree = ui.render({ session: { sessionId: 'root-2' } })

  const firstItem = ui.findAll(tree, node => node.props?.className === 'agy-running-dock-item')[0]
  firstItem.props.onClick()
  assert.deepEqual(ui.resourceCalls, [])
  assert.deepEqual(ui.sessionCalls, [{ parentSessionId: 'root-2', childSessionId: 'c1', mode: 'continuable' }])
})

test('RunningSubagentsDock portals into its own [data-chat-flow] and cleans up host on unmount', () => {
  const makeEl = tag => {
    const el = {
      tagName: tag.toUpperCase(),
      attributes: {},
      children: [],
      parentNode: null,
      setAttribute(name, value) { this.attributes[name] = String(value) },
      appendChild(child) { child.parentNode = this; this.children.push(child); return child },
      removeChild(child) {
        const index = this.children.indexOf(child)
        if (index >= 0) this.children.splice(index, 1)
        child.parentNode = null
        return child
      },
    }
    return el
  }

  const chatFlow = makeEl('div')
  const unrelatedFlow = makeEl('div')
  const scrollRoot = {
    querySelector: selector => (selector === '[data-chat-flow]' ? chatFlow : null),
  }
  const listeners = new Map()
  const mockDocument = {
    createElement: tag => makeEl(tag),
    addEventListener(type, fn) { listeners.set(type, fn) },
    removeEventListener(type) { listeners.delete(type) },
    querySelector: selector => (selector === '[data-chat-flow]' ? unrelatedFlow : null),
  }
  const portals = []
  const ui = createDockHarness({
    document: mockDocument,
    reactDom: {
      createPortal(node, container) {
        portals.push({ node, container })
        return { type: 'portal', props: { container, children: [node] } }
      },
    },
  })

  const board = sampleBoard()
  let tree = ui.render({ session: { sessionId: 'root-1' }, useProjection: () => board }, true)
  assert.equal(tree.props['data-placement'], 'dock')
  assert.equal(typeof tree.props.ref, 'function')
  // Attach mock DOM node whose closest('[data-conversation-scroll]') resolves to scrollRoot
  tree.props.ref({
    closest: selector => (selector === '[data-conversation-scroll]' ? scrollRoot : null),
    contains: () => false,
  })
  // Re-render to run effect or trigger initial mount after ref attach: render with reset=true keeping ref?
  // In createDockHarness, effects run synchronously after render; simulate ref populated before effect on session switch:
  tree = ui.render({ session: { sessionId: 'root-portal' }, useProjection: () => board })
  assert.equal(chatFlow.children.length, 1)
  assert.equal(unrelatedFlow.children.length, 0)
  const flowHost = chatFlow.children[0]
  assert.equal(flowHost.attributes['data-agy-swarm-flow-host'], '')

  // Re-render once state updated to flowHost
  tree = ui.render({ session: { sessionId: 'root-portal' }, useProjection: () => board })
  assert.equal(portals.length, 1)
  assert.equal(portals[0].container, flowHost)
  assert.equal(portals[0].node.props['data-placement'], 'flow')

  // Hiding dock removes flowHost cleanly
  const hidden = ui.render({ session: { sessionId: 'root-portal' }, useProjection: () => null })
  assert.equal(hidden, null)
  assert.equal(chatFlow.children.length, 0)
  assert.equal(flowHost.parentNode, null)
})

test('CSS includes native two-layer shimmer keyframes, deep-diving tokens, dock alignment, and reduced-motion fallback', () => {
  assert.match(source, /@keyframes agy-dock-shimmer-sweep/)
  assert.match(source, /@keyframes agy-dock-shimmer-highlight/)
  assert.match(source, /\.agy-running-dock-trigger\{[^}]*var\(--dsw-alias-label-deep-diving/)
  assert.match(source, /\.agy-running-dock-label-sweep\{[^}]*var\(--dsw-alias-label-deep-diving-shimmer[^}]*animation:agy-dock-shimmer-sweep/)
  assert.match(source, /\.agy-running-dock\[data-placement=dock\]\{[^}]*--dsh-composer-side-clearance[^}]*--dsh-chat-content-width/)
  assert.match(source, /@media\(prefers-reduced-motion:reduce\)\{[^}]*\.agy-running-dock-label-shimmer\{display:none\}/)
})
