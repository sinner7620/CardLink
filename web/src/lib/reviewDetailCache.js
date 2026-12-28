export function reviewDetailUsesNote(detail, noteId) {
  return !!noteId && (detail?.record?.sourceNoteId === noteId || !!detail?.answers?.some(answer => answer.id === noteId))
}

// A small shared request queue: opening question + answer never requests twice.
// Keep the existing full-detail protocol; only lifetime and ownership change.
export function createReviewDetailCache(fetchDetail, maxEntries = 6, maxChars = 8 * 1024 * 1024) {
  const entries = new Map(), pending = new Map(), queue = []
  let active = 0, generation = 0, cancelledBefore = 0, chars = 0
  function drain() {
    while (active < 2 && queue.length) {
      const job = queue.shift()
      active++
      Promise.resolve().then(job.run).finally(() => { active--; drain() })
    }
  }
  return {
    get(recordId, version) {
      const key = JSON.stringify([recordId, version])
      if (entries.has(key)) {
        const entry = entries.get(key)
        entries.delete(key); entries.set(key, entry)
        return Promise.resolve(entry.detail)
      }
      if (pending.has(key)) return pending.get(key).request
      const epoch = generation
      const job = { recordId, invalid: false }
      const request = new Promise((resolve, reject) => {
        queue.push({ run: async () => {
          try {
            if (job.invalid || epoch < cancelledBefore) return resolve(null)
            job.started = true
            const detail = await fetchDetail(recordId)
            if (job.invalid || epoch < cancelledBefore) return resolve(null)
            // The answer IDs of an in-flight read are unknown until it returns.
            if (job.changedNotes?.some(id => reviewDetailUsesNote(detail, id))) return resolve(null)
            const size = (detail.questionHtml?.length || 0) + (detail.answers || []).reduce((n, a) => n + (a.html?.length || 0), 0)
            if (detail.answerStatus !== "index-missing" && epoch === generation && size <= maxChars) {
              entries.set(key, { recordId, detail, size }); chars += size
              while (entries.size > maxEntries || chars > maxChars) {
                const oldest = entries.keys().next().value
                chars -= entries.get(oldest).size; entries.delete(oldest)
              }
            }
            resolve(detail)
          } catch (error) { if (job.invalid) resolve(null); else reject(error) }
          finally { if (pending.get(key) === job) pending.delete(key) }
        } })
      })
      job.request = request
      pending.set(key, job); drain()
      return request
    },
    // Invalidate every version of a changed question, including queued reads.
    // A separate answer can reference the same note under a different record.
    invalidate(ids, noteId) {
      const affected = new Set(ids)
      if (noteId) for (const entry of entries.values()) {
        if (reviewDetailUsesNote(entry.detail, noteId)) affected.add(entry.recordId)
      }
      for (const [key, entry] of entries) {
        if (!affected.has(entry.recordId)) continue
        entries.delete(key)
        chars -= entry.size
      }
      for (const [key, job] of pending) {
        if (!affected.has(job.recordId)) {
          if (noteId && job.started) (job.changedNotes ??= []).push(noteId)
          continue
        }
        job.invalid = true
        pending.delete(key)
      }
      return affected
    },
    clear({ cancelQueued = false } = {}) {
      generation++
      // Annotation edits invalidate the cache but other open rows still need
      // their results. Only a departing page abandons the whole queue.
      if (cancelQueued) cancelledBefore = generation
      entries.clear()
      pending.clear()
      chars = 0
    },
    get size() { return entries.size }
  }
}
