import { randomUUID } from 'node:crypto'
import { validAlias } from './alias.js'
import { DEFAULT_MAX_WORKERS_PER_ROUND, DEFAULT_QUIET_MS, LIMITS, blockedModelKey,
  missingRouteField, sanitizeDisplayName } from './config-policy.js'

export { DEFAULT_MAX_WORKERS_PER_ROUND, DEFAULT_QUIET_MS, LIMITS, sanitizeDisplayName }

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const fail = message => { throw new Error('Invalid swarm configuration: ' + message) }

function text(value, field, max, required = true) {
  if (typeof value !== 'string') fail(`${field} must be a string.`)
  const result = value.trim()
  if (required && !result) fail(`${field} requires text.`)
  if (result.length > max) fail(`${field} exceeds ${max} characters.`)
  return result
}

function array(value, field, max) {
  if (!Array.isArray(value)) fail(`${field} must be an array.`)
  if (value.length > max) fail(`${field} exceeds ${max} entries.`)
  return value
}

function alias(value, field) {
  const name = text(value, field, 32)
  try { return validAlias(name) } catch (error) { fail(`${field}: ${error.message}`) }
}

function optionalText(target, key, value, field, max) {
  if (value === undefined || value === null) return
  const normalized = text(value, field, max, false)
  if (normalized) target[key] = normalized
}

/** Exact, case-sensitive provider/model policy shared by every activation and route-selection path. */
export function assertRouteAllowed(route, blockedModels = []) {
  if (typeof route?.provider !== 'string' || typeof route?.model !== 'string') return
  const key = `${route.provider}/${route.model}`
  if (blockedModels.includes(key)) {
    throw new Error(`Model ${key} is blocked for this Whale Pod. Remove it from blockedModels or pick another model.`)
  }
}

function normalizeWorker(input, path) {
  if (!isObject(input)) fail(`${path} must be an object.`)
  const provider = text(input.provider ?? '', `${path}.provider`, LIMITS.provider, false)
  const model = text(input.model ?? '', `${path}.model`, LIMITS.model, false)
  const reasoningEffort = input.reasoningEffort === undefined || input.reasoningEffort === null ? undefined
    : text(input.reasoningEffort, `${path}.reasoningEffort`, LIMITS.reasoningEffort, false)
  const missing = missingRouteField({ provider, model, reasoningEffort })
  if (missing === 'provider' || missing === 'model') fail(`${path}: provider and model must either both be set or both be empty to inherit the coordinator.`)
  if (missing === 'reasoningEffort') fail(`${path}.reasoningEffort requires an explicit provider and model.`)
  const worker = {
    name: alias(input.name, `${path}.name`),
    brief: text(input.brief, `${path}.brief`, LIMITS.brief),
    provider,
    model,
  }
  optionalText(worker, 'role', input.role, `${path}.role`, LIMITS.role)
  // 显示名只用于界面展示，不参与 @提及、唤醒或验收匹配，因此允许任意可见字符（含中文）。
  optionalText(worker, 'displayName', sanitizeDisplayName(input.displayName), `${path}.displayName`, LIMITS.displayName)
  if (reasoningEffort) worker.reasoningEffort = reasoningEffort
  if (input.group !== undefined && input.group !== null && String(input.group).trim()) {
    worker.group = alias(input.group, `${path}.group`)
  }
  optionalText(worker, 'cwd', input.cwd, `${path}.cwd`, LIMITS.cwd)
  return worker
}

/** Validate and return a complete, fresh configuration with stable rule ids. */
export function normalizeConfig(input) {
  if (input === undefined) input = {}
  if (!isObject(input)) fail('config must be an object.')
  const quietMs = input.quietMs ?? DEFAULT_QUIET_MS
  if (!Number.isSafeInteger(quietMs) || quietMs < 0 || quietMs > LIMITS.quietMs) {
    fail(`quietMs must be an integer from 0 to ${LIMITS.quietMs}.`)
  }
  const autoAssign = input.autoAssign ?? true
  if (typeof autoAssign !== 'boolean') fail('autoAssign must be a boolean.')
  const blockedValues = array(input.blockedModels ?? [], 'blockedModels', LIMITS.blockedModels)
  const blockedModels = blockedValues.map((value, index) => {
    const key = blockedModelKey(value)
    if (!key) fail(`blockedModels[${index}] must be "provider/model".`)
    return key
  })
  const maxWorkersPerRound = input.maxWorkersPerRound ?? DEFAULT_MAX_WORKERS_PER_ROUND
  if (!Number.isSafeInteger(maxWorkersPerRound) || maxWorkersPerRound < 1 || maxWorkersPerRound > LIMITS.maxWorkersPerRound) {
    fail(`maxWorkersPerRound must be an integer from 1 to ${LIMITS.maxWorkersPerRound}.`)
  }
  const sourceRules = array(input.rules ?? [], 'rules', LIMITS.rules)
  const ruleIds = new Set(), ruleNames = new Set(), workerNames = new Set(), groups = new Set()
  let workerCount = 0
  const rules = sourceRules.map((source, ruleIndex) => {
    const path = `rules[${ruleIndex}]`
    if (!isObject(source)) fail(`${path} must be an object.`)
    const id = source.id === undefined || source.id === null || !String(source.id).trim()
      ? randomUUID() : text(source.id, `${path}.id`, LIMITS.ruleId)
    if (ruleIds.has(id)) fail(`duplicate rule id: ${id}`)
    ruleIds.add(id)
    const name = text(source.name, `${path}.name`, LIMITS.ruleName)
    const foldedName = name.toLowerCase()
    if (ruleNames.has(foldedName)) fail(`duplicate rule name: ${name}`)
    ruleNames.add(foldedName)
    const enabled = source.enabled ?? true
    if (typeof enabled !== 'boolean') fail(`${path}.enabled must be a boolean.`)
    const match = source.match ?? 'any'
    if (match !== 'any' && match !== 'all') fail(`${path}.match must be any or all.`)
    const taskTypeValues = array(source.taskTypes ?? [], `${path}.taskTypes`, LIMITS.taskTypes)
    const seenTaskTypes = new Set(), taskTypes = []
    for (let index = 0; index < taskTypeValues.length; index++) {
      const taskType = text(taskTypeValues[index], `${path}.taskTypes[${index}]`, LIMITS.taskType)
      const folded = taskType.toLowerCase()
      if (!seenTaskTypes.has(folded)) { seenTaskTypes.add(folded); taskTypes.push(taskType) }
    }
    const keywordValues = array(source.keywords ?? [], `${path}.keywords`, LIMITS.keywords)
    const seenKeywords = new Set(), keywords = []
    for (let index = 0; index < keywordValues.length; index++) {
      const keyword = text(keywordValues[index], `${path}.keywords[${index}]`, LIMITS.keyword)
      const folded = keyword.toLowerCase()
      if (!seenKeywords.has(folded)) { seenKeywords.add(folded); keywords.push(keyword) }
    }
    if (!keywords.length) fail(`${path}.keywords requires at least one keyword.`)
    const workerValues = array(source.workers ?? [], `${path}.workers`, LIMITS.workersPerRule)
    if (!workerValues.length) fail(`${path}.workers requires at least one worker.`)
    const workers = workerValues.map((worker, workerIndex) => {
      workerCount++
      if (workerCount > LIMITS.workersTotal) fail(`workers exceed ${LIMITS.workersTotal} entries in total.`)
      const normalized = normalizeWorker(worker, `${path}.workers[${workerIndex}]`)
      try { assertRouteAllowed(normalized, blockedModels) }
      catch (error) { fail(`${path}.workers[${workerIndex}]: ${error.message}`) }
      if (workerNames.has(normalized.name)) fail(`duplicate worker name: ${normalized.name}`)
      workerNames.add(normalized.name)
      if (normalized.group) groups.add(normalized.group)
      return normalized
    })
    return { id, name, enabled, match, taskTypes, keywords, workers }
  })
  for (const group of groups) if (workerNames.has(group)) fail(`group collides with worker name: ${group}`)
  const config = { quietMs, autoAssign, blockedModels, maxWorkersPerRound, rules }
  if (Buffer.byteLength(JSON.stringify(config), 'utf8') > LIMITS.configBytes) {
    fail(`serialized config exceeds ${LIMITS.configBytes} bytes.`)
  }
  return config
}

export function copyConfig(config) {
  return structuredClone(config)
}

/**
 * Resolve matching rules in display order. Workers use plan()'s internal route shape;
 * Remote configuration always retains the public flat provider/model shape.
 */
/**
 * Does one keyword occur in the objective?
 *
 * 中文没有词边界，只能走子串；纯 ASCII 的短词必须按词边界匹配。否则 `UE` 会命中
 * confluence/queue/value，`test` 会命中 latest —— 真机上就出现过「你没提交git和发
 * confluence 吗？」命中 `ue`、自动开出 5 个 max effort worker 的情况。
 */
const ASCII_WORD = /^[a-z0-9]+$/
const SHORT_WORD_MAX = 4
function keywordMatches(haystack, keyword) {
  if (ASCII_WORD.test(keyword) && keyword.length <= SHORT_WORD_MAX) {
    return new RegExp(`(?:^|[^a-z0-9])${keyword}(?:[^a-z0-9]|$)`).test(haystack)
  }
  return haystack.includes(keyword)
}

/**
 * 看起来像问句而不是任务：以 ? 结尾，或含「吗」「呢」。
 * 自动组队不该把这类话当成开发任务派出去。
 */
export function looksLikeQuestion(objective) {
  const text = String(objective == null ? '' : objective).trim()
  if (!text) return false
  return /[?？]\s*$/.test(text) || /[吗呢]/.test(text)
}

export function resolveAutoAssignment(input, objective, options = {}) {
  const config = normalizeConfig(input)
  if (!config.autoAssign) return { config, mode: 'followup', rules: [], workers: [] }
  if (typeof objective !== 'string' || !objective.trim()) throw new Error('objective requires text.')
  // 自动建队才降级问句；显式 /swarm 是用户的明确意图，不拦。
  if (options.downgradeQuestions && looksLikeQuestion(objective)) return { config, mode: 'followup', rules: [], workers: [] }
  const haystack = objective.toLowerCase()
  const rules = config.rules.filter(rule => {
    if (!rule.enabled) return false
    const keywords = rule.keywords.map(keyword => keyword.toLowerCase())
    return rule.match === 'all' ? keywords.every(keyword => keywordMatches(haystack, keyword))
      : keywords.some(keyword => keywordMatches(haystack, keyword))
  })
  const workers = rules.flatMap(rule => rule.workers.map(worker => ({
    name: worker.name,
    brief: worker.brief,
    // 显示名只是 UI 标签，但必须随自动建队一起带进董事会，否则「规则建队」的成员
    // 永远只剩 @别名（0.7.0 的 displayName 只覆盖了显式 swarm_assign，这里补上）。
    ...(worker.displayName && { displayName: worker.displayName }),
    ...(worker.provider && { route: {
      provider: worker.provider,
      model: worker.model,
      ...(worker.reasoningEffort && { reasoningEffort: worker.reasoningEffort }),
    } }),
    ...(worker.group && { group: worker.group }),
    ...(worker.cwd && { cwd: worker.cwd }),
  })))
  return workers.length ? { config, mode: 'auto', rules, workers }
    : { config, mode: 'followup', rules: [], workers: [] }
}
