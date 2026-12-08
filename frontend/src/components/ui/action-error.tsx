import { AttentionNote } from "@/components/ui/attention-note";

export function ActionError({
  message,
  technical,
  className = "",
}: {
  message: string;
  technical?: string;
  className?: string;
}) {
  return (
    <AttentionNote title="Needs attention" technical={technical} className={className}>
      <p className="text-sm text-ink">{message}</p>
    </AttentionNote>
  );
}
