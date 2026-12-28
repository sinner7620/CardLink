export interface ReviewDetailCache {
  get(recordId: string, version: string): Promise<any>
  invalidate(ids: Iterable<string>, noteId?: string): Set<string>
  clear(options?: { cancelQueued?: boolean }): void
  readonly size: number
}
export function reviewDetailUsesNote(detail: any, noteId?: string): boolean
export function createReviewDetailCache(
  fetchDetail: (recordId: string) => Promise<any>,
  maxEntries?: number,
  maxChars?: number
): ReviewDetailCache
