import { Loader2 } from "lucide-react";

export default function Suspense() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading page"
      className="grid min-h-screen place-items-center bg-background"
      role="status"
    >
      <span className="flex items-center gap-2 text-xs font-medium text-mainGreen">
        <Loader2
          aria-hidden="true"
          className="size-4 animate-spin motion-reduce:animate-none"
        />
        Loading…
      </span>
    </div>
  );
}
