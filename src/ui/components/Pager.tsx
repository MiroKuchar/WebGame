/** "◀ 2 / 5 ▶" under a paged list. Hidden when everything fits on one page. */
export function Pager({ page, pages, prev, next }: { page: number; pages: number; prev: () => void; next: () => void }) {
  if (pages <= 1) return null;
  return (
    <div className="pager">
      <button className="ghost" disabled={page === 0} onClick={prev} aria-label="Previous page">
        ◀
      </button>
      <span className="muted small">
        {page + 1} / {pages}
      </span>
      <button className="ghost" disabled={page >= pages - 1} onClick={next} aria-label="Next page">
        ▶
      </button>
    </div>
  );
}
