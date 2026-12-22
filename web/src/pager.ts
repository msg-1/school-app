/** Page numbers to show: the first, the last and those around the current one. 0 stands for a gap. */
export function pageNumbers(page: number, last: number) {
  const near = [...new Set([1, page - 1, page, page + 1, last])].filter((n) => n >= 1 && n <= last).sort((a, b) => a - b)
  return near.flatMap((n, i) => {
    const gap = n - (near[i - 1] ?? 0)
    // A gap of one page shows that page instead of dots.
    return gap === 2 ? [n - 1, n] : gap > 2 ? [0, n] : [n]
  })
}
