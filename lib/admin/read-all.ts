/**
 * Reads every row of a query in pages of 1,000. Supabase hands back at most
 * 1,000 rows per request, and a year-long job with a few crews has more crew
 * days than that (Dec 18: "some jobs may take a year"). `page` builds the same
 * query with `.range(from, to)` on the end; order it so pages don't overlap.
 */
export async function readAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>,
  max = 20000
): Promise<{ data: T[]; error: { message: string; code?: string } | null }> {
  const out: T[] = []
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await page(from, from + 999)
    if (error) return { data: out, error }
    const rows = (data ?? []) as T[]
    out.push(...rows)
    if (rows.length < 1000) break
  }
  return { data: out, error: null }
}
