import { ChevronLeft, ChevronRight } from "lucide-react";

/** Si no caben todas: primera, última y las vecinas de la actual. null es un salto. */
function visiblePages(page: number, totalPages: number): Array<number | null> {
  const pages: number[] = [];
  for (let p = 1; p <= totalPages; p++) {
    if (totalPages <= 7 || p === 1 || p === totalPages || Math.abs(p - page) <= 1) pages.push(p);
  }
  return pages.flatMap((p, i) => (i > 0 && p - pages[i - 1] > 1 ? [null, p] : [p]));
}

const buttonClass =
  "min-w-8 h-8 px-2 inline-flex items-center justify-center rounded-lg border text-xs tabular-nums disabled:opacity-35";

export default function Pagination({
  page,
  totalPages,
  disabled,
  onChange,
}: {
  page: number;
  totalPages: number;
  disabled: boolean;
  onChange: (page: number) => void;
}) {
  return (
    <nav aria-label="Páginas" className="flex items-center gap-1">
      <button
        onClick={() => onChange(page - 1)}
        disabled={disabled || page <= 1}
        aria-label="Página anterior"
        className={`${buttonClass} border-gray-300 text-gray-600 enabled:hover:bg-white`}
      >
        <ChevronLeft className="w-4 h-4" />
      </button>
      {visiblePages(page, totalPages).map((p, i) =>
        p === null ? (
          <span key={`gap-${i}`} className="px-1 text-xs text-gray-400">
            …
          </span>
        ) : (
          <button
            key={p}
            onClick={() => p !== page && onChange(p)}
            disabled={disabled && p !== page}
            aria-label={`Página ${p}`}
            aria-current={p === page ? "page" : undefined}
            className={`${buttonClass} ${
              p === page
                ? "border-navy bg-navy text-white font-semibold"
                : "border-gray-300 text-gray-600 enabled:hover:bg-white"
            }`}
          >
            {p}
          </button>
        )
      )}
      <button
        onClick={() => onChange(page + 1)}
        disabled={disabled || page >= totalPages}
        aria-label="Página siguiente"
        className={`${buttonClass} border-gray-300 text-gray-600 enabled:hover:bg-white`}
      >
        <ChevronRight className="w-4 h-4" />
      </button>
    </nav>
  );
}
