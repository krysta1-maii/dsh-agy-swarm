// Pure readers for the Host, PR exporter, and embedded Web client. Record numbers
// are board-local, monotonic IDs. Names cannot be reused within a board.
const revisionPrefix = 'Revised assignment. Submit a new report.\n'

function briefOf(post, member) {
  if (!Array.isArray(post?.to) || !post.to.includes(member.name) || typeof post.text !== 'string') return null
  if (post.fact) {
    const assigned = post.kind === 'brief' && post.from === 'coordinator'
    const revised = post.kind === 'post' && ['coordinator', 'user'].includes(post.from)
    const { type, memberId, brief } = post.fact
    if ((!assigned && !revised) || type !== 'brief' || !memberId || memberId !== member.id) return null
    return typeof brief === 'string' && brief.trim() ? brief : null
  }
  if (post.from === 'coordinator' && post.kind === 'brief') return post.text
  if (post.kind === 'post' && ['coordinator', 'user'].includes(post.from) && post.text?.startsWith(revisionPrefix)) {
    return post.text.slice(revisionPrefix.length)
  }
  return null
}

function reviewOf(post) {
  if (post?.kind !== 'review' || typeof post.text !== 'string') return null
  if (post.fact) {
    const fact = post.fact
    return fact.type === 'review' && ['changes', 'pass'].includes(fact.verdict)
      && typeof fact.workerName === 'string' && typeof fact.evidence === 'string'
      && Number.isSafeInteger(fact.reportNo) && fact.reportNo > 0 ? fact : null
  }
  const match = /^@([a-z][a-z0-9-]{0,31}) #(\d+) \[(changes|pass)\](?:\s+([\s\S]*))?$/.exec(post.text)
  return match ? { workerName: match[1], reportNo: Number(match[2]), verdict: match[3], evidence: (match[4] || '').trim() } : null
}

// An imported snapshot can contain duplicate handles or duplicate session ids.
// Only unambiguous participants may be credited with an independent verdict.
function uniqueRoster(members) {
  if (!members) return null
  const byName = new Map(), ids = new Set(), duplicates = new Set()
  for (const member of members) {
    if (ids.has(member.id)) duplicates.add(member.id)
    ids.add(member.id)
    byName.set(member.name, byName.has(member.name) ? null : member)
  }
  for (const [name, member] of byName) {
    if (typeof name !== 'string' || !name.trim() || typeof member?.id !== 'string'
        || !member.id.trim() || duplicates.has(member.id)) byName.delete(name)
  }
  return byName
}

function signedByReviewer(post, decision, member, reviewer, briefNo, roster, retired) {
  if (!decision.evidence.trim() || post.from !== reviewer || retired.has(reviewer)) return false
  const recipient = decision.verdict === 'pass' ? 'coordinator' : member.name
  if (!Array.isArray(post.to) || post.to.length !== 1 || post.to[0] !== recipient) return false
  const signer = roster?.get(reviewer)
  if (roster) {
    const author = roster.get(member.name)
    // 小队伍不另派验收员时（verify: self），签收人就是协调者——它仍然不是作者本人，
    // 所以「独立签收」的语义保留；有独立验收员时协调者仍然不能代签。
    const signerAllowed = signer?.role === 'verifier' || (signer?.role === 'coordinator' && reviewer === 'coordinator')
    if (author?.role !== 'worker' || author.id !== member.id || !signerAllowed || retired.has(signer.id)) return false
  }
  return !post.fact || (decision.memberId === member.id && decision.briefNo === briefNo
    && (!signer || decision.reviewerId === signer.id))
}

function reportMatches(post, member, briefNo, reviewer, structured, revisedLegacy) {
  const recipient = Array.isArray(post.to) && post.to.length === 1 ? post.to[0] : ''
  if (!recipient || briefNo <= 0 || post.no <= briefNo || typeof post.text !== 'string' || !post.text.trim()) return false
  if (structured && reviewer !== recipient) return false
  if (!post.fact) return !revisedLegacy
  const fact = post.fact
  return fact.type === 'report' && fact.memberId === member.id && fact.briefNo === briefNo && fact.reviewer === recipient
}

// One chronological fold is also used for a prefix during replay. A report
// carries its assigned reviewer in v1's single-recipient envelope; a handoff
// of a pending report has a distinct coordinator-authored record.
function deliveryFacts(member, posts, members, reviewersAtPost, roster = uniqueRoster(members)) {
  let brief = '', briefNo = 0, report = null, review = null, reviewer = '', latest = null
  const retired = new Set()
  let structured = false, revisedLegacy = false, conflictingReview = false
  let previousNo = 0, ordered = true
  for (const post of posts) {
    if (!Number.isSafeInteger(post.no) || post.no <= previousNo) ordered = false
    previousNo = post.no
    const revised = structured && !post.fact && post.kind === 'post' ? null : briefOf(post, member)
    if (revised != null) {
      revisedLegacy = briefNo > 0 || post.kind === 'post'
      structured = !!post.fact
      brief = revised
      briefNo = post.no
      report = review = null
      conflictingReview = false
      reviewer = post.fact?.reviewer || reviewer
    }
    if (post.kind === 'report' && post.from === member.name) {
      report = reportMatches(post, member, briefNo, reviewer, structured, revisedLegacy) ? post : null
      review = null
      conflictingReview = false
      if (report) reviewer = post.to[0]
    }
    if (post.kind === 'notice' && post.from === 'coordinator') {
      if (post.fact?.type === 'retire') {
        retired.add(post.fact.memberId)
        if (Array.isArray(post.fact.workers) && post.fact.workers.includes(member.id)) reviewer = post.fact.nextReviewer
      } else {
        const name = /^Retired @([a-z][a-z0-9-]{0,31})$/.exec(post.text)?.[1]
        if (name) retired.add(name)
      }
    }
    if (!structured && !post.fact && report && post.kind === 'post' && post.from === 'coordinator'
        && post.to?.length === 1 && post.text === 'Review @' + member.name + ' report #' + report.no + '.') {
      reviewer = post.to[0]
    }
    const decision = reviewOf(post)
    if (post.from === member.name || (Array.isArray(post.to) && post.to.includes(member.name)) || decision?.workerName === member.name) latest = post
    if (decision?.workerName === member.name && reviewersAtPost) reviewersAtPost.set(post, reviewer)
    if (!decision || !report || decision.workerName !== member.name || decision.reportNo !== report.no) continue
    if (post.no <= report.no || !signedByReviewer(post, decision, member, reviewer, briefNo, roster, retired)) continue
    // A report must return to pending through resubmission before the Host can
    // record another verdict. Conflicting decisions in an export are unknown.
    if (review || conflictingReview) { review = null; conflictingReview = true }
    else review = post
  }
  return { brief, briefNo, report, review, reviewer, latest, ordered, passed: ordered && reviewOf(review)?.verdict === 'pass' }
}

// Build an index for a single immutable projection. A review targets its named
// worker even when the public envelope is addressed to the coordinator.
// Retirement records apply to every history because they can invalidate a signer.
function indexHistory(board) {
  const { posts, members } = board
  const roster = uniqueRoster(members)
  const histories = new Map(members.map(member => [member.name, []]))
  const byNo = new Map()
  const facts = new Map()
  let ordered = true
  let previous = 0
  for (const post of posts) {
    if (!Number.isSafeInteger(post.no) || post.no <= previous) ordered = false
    previous = post.no
    byNo.set(post.no, post)
    if (post.fact?.type === 'retire' || (post.kind === 'notice' && post.from === 'coordinator')) {
      for (const history of histories.values()) history.push(post)
      continue
    }
    const involved = new Set(Array.isArray(post.to) ? post.to : [])
    involved.add(post.from)
    const review = reviewOf(post)
    if (review) involved.add(review.workerName)
    for (const name of involved) histories.get(name)?.push(post)
  }
  const reviewersAtPost = new Map()
  function forMember(member) {
    if (!facts.has(member)) {
      const chain = deliveryFacts(member, histories.get(member.name) || [], members, reviewersAtPost, roster)
      if (!ordered) {
        chain.ordered = false
        chain.passed = false
      }
      facts.set(member, chain)
    }
    return facts.get(member)
  }
  return { byNo, forMember, reviewersAtPost, ordered, roster }
}

function currentReport(member, facts) {
  return facts.ordered && Boolean(facts.report) && facts.report.no === member.report
    && (member.briefNo == null || member.briefNo === facts.briefNo)
    && (member.brief == null || member.brief === facts.brief)
}

function currentPass(member, facts) {
  return member.verdict === 'pass' && facts.passed && currentReport(member, facts)
}

// Legacy projections may contain a pass/changes member field without the
// corresponding assignment, report, or independent review. Expose uncertainty
// wherever that projection is displayed.
function recordedVerdict(member, facts) {
  if (member.verdict === 'pass') return currentPass(member, facts) ? 'pass' : 'unverified'
  if (member.verdict === 'changes' && (!currentReport(member, facts)
      || reviewOf(facts.review)?.verdict !== 'changes')) return 'unverified'
  if (member.verdict === 'pending' && member.report && (!currentReport(member, facts) || facts.review)) return 'unverified'
  return member.verdict
}

// Posts preserve assignment and retirement, not live process state or route changes.
// Hide fields that cannot be reconstructed rather than projecting future state backwards.
function boardAt(board, count) {
  if (count >= board.posts.length) return board
  const posts = board.posts.slice(0, Math.max(0, count))
  const history = indexHistory({ members: board.members, posts })
  const members = board.members.flatMap(member => {
    const child = member.role === 'worker' || member.role === 'verifier'
    const facts = history.forMember(member)
    if (child && !facts.briefNo) return []
    const retired = posts.some(post => post.fact?.type === 'retire' ? post.fact.memberId === member.id
      : post.kind === 'notice' && post.from === 'coordinator' && post.text === 'Retired @' + member.name)
    return [{ id: member.id, name: member.name, displayName: member.displayName, role: member.role, group: member.group,
      state: retired ? 'killed' : 'historical', brief: facts.brief || (child ? '' : member.brief),
      briefNo: facts.briefNo, reviewer: facts.reviewer, report: facts.report?.no || 0,
      verdict: reviewOf(facts.review)?.verdict || 'pending' }]
  })
  return { ...board, phase: 'active', title: board.objective?.split('\n')[0]?.slice(0, 90) || '', members, posts }
}

function briefVersion(board, member) {
  return member.briefNo ?? deliveryFacts(member, board.posts, board.members).briefNo
}

export { boardAt, briefOf, briefVersion, currentPass, currentReport, deliveryFacts, indexHistory, recordedVerdict, reviewOf, revisionPrefix }
