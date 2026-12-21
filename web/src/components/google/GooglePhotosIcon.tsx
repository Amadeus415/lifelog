import type { LucideProps } from 'lucide-react';
import { forwardRef } from 'react';

/** The four-petal pinwheel, shaped so it works anywhere a Lucide icon does. */
export const GooglePhotosIcon = forwardRef<SVGSVGElement, LucideProps>(function GooglePhotosIcon({ className }, ref) {
  return (
    <svg ref={ref} viewBox="0 0 24 24" className={className} aria-hidden>
      <path fill="#ea4335" d="M12 1.5a5.25 5.25 0 0 1 0 10.5z" />
      <path fill="#4285f4" d="M22.5 12A5.25 5.25 0 0 1 12 12z" />
      <path fill="#34a853" d="M12 22.5A5.25 5.25 0 0 1 12 12z" />
      <path fill="#fbbc04" d="M1.5 12A5.25 5.25 0 0 1 12 12z" />
    </svg>
  );
});
