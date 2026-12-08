"use client";

import { useState } from "react";
import {
  ChevronDown,
  Plus,
  Building2,
  Landmark,
  Handshake,
  Users,
  User,
  Globe,
  Heart,
  Building,
  UsersRound,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusStamp } from "@/components/ui/status-stamp";
import type { Entity, EntityIconName } from "@/types/dashboard";
import { ENTITY_ICON_NAMES, ENTITY_TYPE_LABELS } from "@/types/dashboard";

const ICON_COMPONENTS: Record<EntityIconName, typeof Building2> = {
  "building-2": Building2,
  landmark: Landmark,
  handshake: Handshake,
  users: Users,
  user: User,
  globe: Globe,
  heart: Heart,
  building: Building,
  "users-round": UsersRound,
};

function EntityIcon({ type, className }: { type: EntityIconName; className?: string }) {
  const Icon = ICON_COMPONENTS[type];
  return <Icon aria-hidden="true" className={className} />;
}

interface EntityHeaderProps {
  entity: Entity | null;
  entities: Entity[];
  isLoading?: boolean;
  onEntityChange: (entityId: string) => void;
}

interface IdentifierDisplay {
  label: string;
  value: string;
}

function formatIdentifiers(entity: Entity): IdentifierDisplay[] {
  const displays: IdentifierDisplay[] = [];

  if (entity.identifiers.crn) {
    displays.push({ label: "Company number", value: entity.identifiers.crn });
  }
  if (entity.identifiers.utr) {
    displays.push({ label: "Taxpayer reference", value: entity.identifiers.utr });
  }
  if (entity.identifiers.vrn) {
    displays.push({ label: "VAT number", value: entity.identifiers.vrn });
  }
  if (entity.identifiers.charityNumber) {
    displays.push({ label: "Charity number", value: entity.identifiers.charityNumber });
  }

  return displays.slice(0, 3);
}

export function EntityHeader({
  entity,
  entities,
  isLoading,
  onEntityChange,
}: EntityHeaderProps) {
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);

  if (isLoading) {
    return <EntityHeaderSkeleton />;
  }

  if (!entity) {
    return <EntityHeaderEmpty />;
  }

  const identifiers = formatIdentifiers(entity);
  const entityIconName = ENTITY_ICON_NAMES[entity.type];
  const entityTypeLabel = ENTITY_TYPE_LABELS[entity.type];

  return (
    <div className="rounded-2xl border border-line bg-surface p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-line bg-surface-muted">
            <EntityIcon type={entityIconName} className="h-6 w-6 text-ink-soft" />
          </div>
          <div>
            <h2 className="text-xl font-semibold text-ink">{entity.name}</h2>
            <p className="text-sm text-ink-soft">{entityTypeLabel}</p>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-soft">
              {identifiers.map((id, index) => (
                <span key={id.label} className="flex items-center">
                  {index > 0 && <span aria-hidden="true" className="mx-2 h-1 w-1 rounded-full bg-line-strong" />}
                  <span className="font-medium text-ink">{id.label}:</span>&nbsp;
                  <span className="font-mono tabular-nums">{id.value}</span>
                </span>
              ))}
            </div>
          </div>
        </div>

        {entities.length > 1 && (
          <div className="relative">
            <Button
              variant="outline"
              aria-expanded={isDropdownOpen}
              onClick={() => setIsDropdownOpen(!isDropdownOpen)}
              className="flex items-center gap-2"
            >
              Switch business
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  "h-4 w-4 transition-transform",
                  isDropdownOpen && "rotate-180"
                )}
              />
            </Button>

            {isDropdownOpen && (
              <div className="soft-shadow absolute right-0 top-full z-10 mt-2 w-80 rounded-2xl border border-line-strong bg-surface">
                <div className="py-2">
                  {entities.map((e) => (
                    <button
                      key={e.id}
                      type="button"
                      onClick={() => {
                        onEntityChange(e.id);
                        setIsDropdownOpen(false);
                      }}
                      className={cn(
                        "flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-paper",
                        e.id === entity.id && "bg-surface-muted"
                      )}
                    >
                      <EntityIcon type={ENTITY_ICON_NAMES[e.type]} className="h-5 w-5 text-ink-soft" />
                      <div className="flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-ink">
                            {e.name}
                          </span>
                          {e.id === entity.id && (
                            <StatusStamp kind="recorded" label="Selected" />
                          )}
                        </div>
                        <span className="text-sm text-ink-soft">
                          {ENTITY_TYPE_LABELS[e.type]}
                        </span>
                      </div>
                    </button>
                  ))}
                  <div className="mt-2 border-t border-line pt-2">
                    <button
                      type="button"
                      className="flex w-full items-center gap-3 px-4 py-3 text-left font-medium text-accent transition-colors hover:bg-accent-soft hover:text-accent-deep"
                    >
                      <Plus aria-hidden="true" className="h-4 w-4" />
                      <span>Add a business</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function EntityHeaderSkeleton() {
  return (
    <div className="rounded-2xl border border-line bg-surface p-6">
      <div className="flex items-start justify-between">
        <div className="flex items-start gap-4">
          <Skeleton className="h-12 w-12 rounded-xl" />
          <div>
            <Skeleton className="h-6 w-48" />
            <Skeleton className="mt-1 h-4 w-32" />
            <div className="mt-2 flex gap-4">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-4 w-26" />
            </div>
          </div>
        </div>
        <Skeleton className="h-10 w-32" />
      </div>
    </div>
  );
}

function EntityHeaderEmpty() {
  return (
    <div className="rounded-2xl border border-line bg-surface p-6">
      <div className="py-4 text-center">
        <p className="mb-4 text-ink-soft">
          Welcome! Let&apos;s add your first business.
        </p>
        <Button>
          <Plus aria-hidden="true" className="mr-2 h-4 w-4" />
          Add your first business
        </Button>
      </div>
    </div>
  );
}

export { EntityHeaderSkeleton };
