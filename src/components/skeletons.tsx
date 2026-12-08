// Placeholders shown while the product list is rendered on the server, shaped like the real page so nothing jumps.
// Only on routes that never answer 404: a loading boundary starts the response early, so a missing page would get a 200.

function Bar({ className = "" }: Readonly<{ className?: string }>) {
  return <div className={`skeleton rounded-full ${className}`} />;
}

export function CardSkeleton() {
  return (
    <div aria-hidden>
      <div className="skeleton aspect-square rounded-2xl" />
      <Bar className="mt-3 h-3.5 w-11/12" />
      <Bar className="mt-2 h-3.5 w-2/3" />
      <Bar className="mt-3 h-4 w-1/3" />
    </div>
  );
}

export function GridSkeleton({ count = 8 }: Readonly<{ count?: number }>) {
  return (
    <div className="grid grid-cols-2 gap-2.5 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
      {Array.from({ length: count }, (_, i) => (
        <CardSkeleton key={i} />
      ))}
    </div>
  );
}

export function ListingSkeleton() {
  return (
    <div className="container-x pt-6" role="status" aria-label="Loading products">
      <Bar className="h-3.5 w-40" />
      <div className="mt-4 flex items-end justify-between gap-4">
        <div>
          <Bar className="h-9 w-56 sm:w-72" />
          <Bar className="mt-3 h-3.5 w-24" />
        </div>
        <Bar className="h-10 w-40" />
      </div>
      <div className="mt-6 flex gap-2 overflow-hidden">
        {["w-14", "w-20", "w-44", "w-36", "w-48", "w-40"].map((w) => (
          <Bar key={w} className={`h-9 shrink-0 ${w}`} />
        ))}
      </div>
      <div className="mt-6">
        <GridSkeleton />
      </div>
    </div>
  );
}
