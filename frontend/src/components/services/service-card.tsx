import Link from "next/link";
import { ArrowUpRight, ArrowRight } from "lucide-react";
import { SERVICE_AVAILABILITY_LABELS, type TaxService } from "@/lib/tax-services";

/**
 * Common Reader words-plus-edge service status styles (BRAND.md §4 & §12.8).
 * Heather is reserved for actions and identity, never status chips:
 * - available: solid 1.5px line-strong edge on surface, mono caps ink label
 * - guidance: subtle solid hairline on surface-muted, mono caps ink-soft label
 * - sandbox: dashed 1.5px line-strong edge on paper, mono caps ink label
 */
export const SERVICE_STATUS = {
  available: "border-[1.5px] border-solid border-line-strong bg-surface text-ink",
  guidance: "border border-solid border-line bg-surface-muted text-ink-soft",
  sandbox: "border-[1.5px] border-dashed border-line-strong bg-paper text-ink",
} as const;

export function ServiceCard({ service, number }: { service: TaxService; number?: number }) {
  const status = SERVICE_STATUS[service.availability];
  return (
    <article className="flex h-full flex-col rounded-2xl border border-line bg-surface p-6 transition-colors hover:border-line-strong">
      <div className="flex items-center justify-between gap-3">
        <span
          data-service-availability={service.availability}
          className={`rounded-lg px-2.5 py-1 font-mono text-xs font-bold uppercase tracking-[0.12em] ${status}`}
        >
          {SERVICE_AVAILABILITY_LABELS[service.availability]}
        </span>
        {number !== undefined ? <span aria-hidden="true" className="font-mono text-sm text-ink-faint">{String(number).padStart(2, "0")}</span> : <ArrowUpRight aria-hidden="true" className="h-5 w-5 text-ink-faint" />}
      </div>
      <h3 className="mt-5 text-xl font-semibold tracking-tight text-ink">{service.name}</h3>
      <p className="mt-2 text-sm leading-6 text-ink-soft">{service.description}</p>
      <p className="mt-4 border-t border-line pt-4 text-xs leading-5 text-ink-soft">{service.boundary}</p>
      <Link href={service.href} className="ts-link mt-auto inline-flex min-h-11 items-center gap-2 pt-4 text-sm font-semibold">
        {service.action}<ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
      </Link>
    </article>
  );
}
