"use client";

import React, { useState, useCallback } from "react";
import type { SortingActivityConfig } from "@gaps/contracts";

export interface SortingWidgetProps {
  config: SortingActivityConfig;
  placements: Record<string, string>;
  onPlacementsChange: (placements: Record<string, string>) => void;
  disabled?: boolean;
}

const GROUP_COLORS = [
  {
    border: "border-sky-300 dark:border-sky-700",
    bg: "bg-sky-50/60 dark:bg-sky-950/20",
    headerBg: "bg-sky-100/80 dark:bg-sky-900/40",
    badge: "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-300/60",
    activeRing: "ring-2 ring-sky-500",
  },
  {
    border: "border-emerald-300 dark:border-emerald-700",
    bg: "bg-emerald-50/60 dark:bg-emerald-950/20",
    headerBg: "bg-emerald-100/80 dark:bg-emerald-900/40",
    badge: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-300/60",
    activeRing: "ring-2 ring-emerald-500",
  },
  {
    border: "border-purple-300 dark:border-purple-700",
    bg: "bg-purple-50/60 dark:bg-purple-950/20",
    headerBg: "bg-purple-100/80 dark:bg-purple-900/40",
    badge: "bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-300/60",
    activeRing: "ring-2 ring-purple-500",
  },
  {
    border: "border-amber-300 dark:border-amber-700",
    bg: "bg-amber-50/60 dark:bg-amber-950/20",
    headerBg: "bg-amber-100/80 dark:bg-amber-900/40",
    badge: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-300/60",
    activeRing: "ring-2 ring-amber-500",
  },
  {
    border: "border-rose-300 dark:border-rose-700",
    bg: "bg-rose-50/60 dark:bg-rose-950/20",
    headerBg: "bg-rose-100/80 dark:bg-rose-900/40",
    badge: "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-300/60",
    activeRing: "ring-2 ring-rose-500",
  },
];

export function SortingWidget({
  config,
  placements,
  onPlacementsChange,
  disabled = false,
}: SortingWidgetProps) {
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState<string>("");

  const unplacedItems = config.items.filter((item) => !placements[item.id]);
  const placedCount = config.items.length - unplacedItems.length;
  const isComplete = placedCount === config.items.length;

  const handlePlaceItem = useCallback(
    (itemId: string, groupId: string) => {
      if (disabled) return;
      const item = config.items.find((i) => i.id === itemId);
      const group = config.groups.find((g) => g.id === groupId);
      const next = { ...placements, [itemId]: groupId };
      onPlacementsChange(next);
      setSelectedItemId(null);
      if (item && group) {
        setAnnouncement(`Moved ${item.text} to ${group.label}.`);
      }
    },
    [config.groups, config.items, disabled, onPlacementsChange, placements],
  );

  const handleUnplaceItem = useCallback(
    (itemId: string) => {
      if (disabled) return;
      const item = config.items.find((i) => i.id === itemId);
      const next = { ...placements };
      delete next[itemId];
      onPlacementsChange(next);
      setSelectedItemId(itemId);
      if (item) {
        setAnnouncement(`Returned ${item.text} to unsorted items.`);
      }
    },
    [config.items, disabled, onPlacementsChange, placements],
  );

  const handleResetAll = useCallback(() => {
    if (disabled) return;
    onPlacementsChange({});
    setSelectedItemId(null);
    setAnnouncement("All items returned to unsorted tray.");
  }, [disabled, onPlacementsChange]);

  const handleItemClick = useCallback(
    (itemId: string) => {
      if (disabled) return;
      if (selectedItemId === itemId) {
        setSelectedItemId(null);
      } else {
        setSelectedItemId(itemId);
        const item = config.items.find((i) => i.id === itemId);
        if (item) {
          setAnnouncement(`Selected ${item.text}. Tap a group to place it.`);
        }
      }
    },
    [config.items, disabled, selectedItemId],
  );

  const handleGroupClick = useCallback(
    (groupId: string) => {
      if (disabled) return;
      if (selectedItemId) {
        handlePlaceItem(selectedItemId, groupId);
      }
    },
    [disabled, handlePlaceItem, selectedItemId],
  );

  const handleKeyDownItem = useCallback(
    (e: React.KeyboardEvent, itemId: string) => {
      if (disabled) return;
      // Number keys 1-5 to place into corresponding group
      const num = parseInt(e.key, 10);
      if (num >= 1 && num <= config.groups.length) {
        const targetGroup = config.groups[num - 1];
        if (targetGroup) {
          e.preventDefault();
          handlePlaceItem(itemId, targetGroup.id);
          return;
        }
      }
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        handleItemClick(itemId);
      } else if (e.key === "Backspace" || e.key === "Delete") {
        if (placements[itemId]) {
          e.preventDefault();
          handleUnplaceItem(itemId);
        }
      }
    },
    [config.groups, disabled, handleItemClick, handlePlaceItem, handleUnplaceItem, placements],
  );

  return (
    <div
      className="space-y-6"
      data-testid="sorting-widget"
      role="region"
      aria-label="Interactive Sorting Activity"
    >
      {/* Live Region for Screen Reader Announcements */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      {/* Progress & Quick Actions Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-surface rounded-2xl border border-line shadow-2xs">
        <div className="flex items-center gap-3">
          <span className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center text-sm font-black">
            📦
          </span>
          <div>
            <div className="text-xs font-bold text-ink">
              Sorting Progress:{" "}
              <span
                data-testid="sorting-placed-count"
                className={`font-black ${isComplete ? "text-teal-600" : "text-primary"}`}
              >
                {placedCount} / {config.items.length} items placed
              </span>
            </div>
            <p className="text-2xs text-muted">
              {isComplete
                ? "All items placed! Check your sorting below."
                : selectedItemId
                  ? "Tap any group to place the selected item."
                  : "Tap an item, then choose its group."}
            </p>
          </div>
        </div>

        {placedCount > 0 && !disabled && (
          <button
            type="button"
            data-testid="sorting-reset-button"
            onClick={handleResetAll}
            className="px-3 py-1.5 rounded-xl border border-line bg-surface hover:bg-surface-2 text-ink text-xs font-bold transition-colors cursor-pointer min-h-[44px] flex items-center gap-1.5"
            aria-label="Reset all placed items"
          >
            <span>↺</span>
            <span>Reset All</span>
          </button>
        )}
      </div>

      {/* Unsorted Items Tray */}
      {unplacedItems.length > 0 && (
        <div
          className="p-5 bg-surface rounded-3xl border border-line shadow-xs space-y-3"
          data-testid="sorting-unsorted-tray"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-muted">
              Items to Sort ({unplacedItems.length} remaining)
            </h3>
            <span className="text-2xs text-muted hidden sm:inline">
              Tip: Click an item to select, or click a group button directly
            </span>
          </div>

          <div className="flex flex-wrap gap-3">
            {unplacedItems.map((item) => {
              const isSelected = selectedItemId === item.id;
              return (
                <div
                  key={item.id}
                  data-testid={`sorting-item-${item.id}`}
                  tabIndex={disabled ? -1 : 0}
                  role="button"
                  aria-pressed={isSelected}
                  aria-label={`${item.text}${item.hint ? ` (${item.hint})` : ""}. Press 1 to ${config.groups.length} to place into a group.`}
                  onKeyDown={(e) => handleKeyDownItem(e, item.id)}
                  onClick={() => handleItemClick(item.id)}
                  className={`group relative p-3 rounded-2xl border transition-all cursor-pointer outline-hidden ${
                    isSelected
                      ? "bg-primary/10 border-primary ring-2 ring-primary/40 shadow-xs"
                      : "bg-surface-2 border-line hover:border-primary/50 hover:bg-surface focus-visible:ring-2 focus-visible:ring-primary"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="font-bold text-sm text-ink flex items-center pr-2">
                      {item.text}
                    </span>
                    {item.hint && (
                      <span
                        className="text-2xs px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 font-semibold border border-amber-300/40"
                        title={item.hint}
                      >
                        {item.hint}
                      </span>
                    )}
                  </div>

                  {/* Quick-placement group pills on each item card */}
                  {!disabled && (
                    <div className="flex flex-wrap gap-1.5 pt-1 border-t border-line/60">
                      <span className="text-2xs text-muted font-bold self-center mr-1">Move:</span>
                      {config.groups.map((group, gIdx) => (
                        <button
                          key={group.id}
                          type="button"
                          data-testid={`sorting-place-${item.id}-${group.id}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePlaceItem(item.id, group.id);
                          }}
                          className="px-2.5 py-1.5 text-2xs font-extrabold rounded-lg bg-surface border border-line hover:bg-primary hover:text-white transition-colors cursor-pointer min-h-[32px] min-w-[32px] flex items-center justify-center"
                          aria-label={`Place ${item.text} into ${group.label}`}
                          title={`Place into ${group.label} (Press ${gIdx + 1})`}
                        >
                          {group.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Target Groups Buckets */}
      <div
        className={`grid gap-4 ${
          config.groups.length === 2
            ? "grid-cols-1 md:grid-cols-2"
            : config.groups.length === 3
              ? "grid-cols-1 md:grid-cols-3"
              : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"
        }`}
        data-testid="sorting-groups-container"
      >
        {config.groups.map((group, idx) => {
          const color = GROUP_COLORS[idx % GROUP_COLORS.length]!;
          const groupItems = config.items.filter((item) => placements[item.id] === group.id);
          const isTargeted = Boolean(selectedItemId);

          return (
            <div
              key={group.id}
              data-testid={`sorting-group-${group.id}`}
              onClick={() => handleGroupClick(group.id)}
              className={`rounded-3xl border-2 transition-all p-5 flex flex-col justify-between min-h-[220px] ${color.border} ${color.bg} ${
                isTargeted && !disabled ? "cursor-pointer hover:shadow-md hover:scale-[1.01]" : ""
              }`}
              role="region"
              aria-label={`${group.label} group, ${groupItems.length} items`}
            >
              <div>
                {/* Group Header */}
                <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-line/60">
                  <div>
                    <h4 className="text-base font-extrabold text-ink flex items-center gap-2">
                      <span>{group.label}</span>
                      <span className="text-2xs font-black px-2 py-0.5 rounded-full bg-surface border border-line text-muted">
                        {groupItems.length}
                      </span>
                    </h4>
                    {group.description && (
                      <p className="text-2xs text-muted mt-0.5">{group.description}</p>
                    )}
                  </div>
                </div>

                {/* Placed Items in this Group */}
                <div className="space-y-2 min-h-[80px]">
                  {groupItems.length === 0 ? (
                    <div
                      className={`h-20 rounded-2xl border-2 border-dashed border-line/70 flex items-center justify-center text-xs font-bold text-muted transition-colors ${
                        isTargeted ? "bg-primary/5 text-primary border-primary/50" : ""
                      }`}
                    >
                      {selectedItemId && !disabled
                        ? `Click to place selected item here`
                        : "Drop or assign items here"}
                    </div>
                  ) : (
                    groupItems.map((item) => {
                      const isItemSelected = selectedItemId === item.id;
                      const otherGroups = config.groups.filter((g) => g.id !== group.id);
                      return (
                        <div
                          key={item.id}
                          tabIndex={disabled ? -1 : 0}
                          role="button"
                          aria-label={`${item.text} placed in ${group.label}. Press 1 to ${config.groups.length} to move, or Backspace to remove.`}
                          aria-pressed={isItemSelected}
                          data-testid={`sorting-placed-item-${item.id}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleItemClick(item.id);
                          }}
                          onKeyDown={(e) => handleKeyDownItem(e, item.id)}
                          className={`p-3 bg-surface rounded-2xl border transition-all space-y-2 outline-hidden cursor-pointer ${
                            isItemSelected
                              ? "ring-2 ring-primary border-primary shadow-xs"
                              : "border-line shadow-2xs hover:border-primary/50"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-ink">{item.text}</span>
                              {item.hint && (
                                <span className="text-3xs px-1.5 py-0.5 rounded-full bg-surface-2 text-muted font-medium">
                                  {item.hint}
                                </span>
                              )}
                            </div>

                            {!disabled && (
                              <div className="flex items-center gap-1">
                                {/* Return item to unplaced pool */}
                                <button
                                  type="button"
                                  data-testid={`sorting-remove-${item.id}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleUnplaceItem(item.id);
                                  }}
                                  className="w-7 h-7 rounded-xl bg-surface-2 hover:bg-rose-500/10 hover:text-rose-600 text-muted border border-line flex items-center justify-center text-xs font-bold transition-colors cursor-pointer"
                                  aria-label={`Remove ${item.text} from ${group.label}`}
                                  title="Return to unsorted items (or press Backspace)"
                                >
                                  ✕
                                </button>
                              </div>
                            )}
                          </div>

                          {/* Quick-move buttons to other groups to easily reconsider */}
                          {!disabled && otherGroups.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-1 border-t border-line/40">
                              <span className="text-3xs text-muted font-bold self-center mr-0.5">
                                Move:
                              </span>
                              {otherGroups.map((tgtGroup) => (
                                <button
                                  key={tgtGroup.id}
                                  type="button"
                                  data-testid={`sorting-place-${item.id}-${tgtGroup.id}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handlePlaceItem(item.id, tgtGroup.id);
                                  }}
                                  className="px-2 py-1 text-3xs font-extrabold rounded-lg bg-surface-2 border border-line hover:bg-primary hover:text-white transition-colors cursor-pointer min-h-[28px] flex items-center justify-center"
                                  aria-label={`Move ${item.text} to ${tgtGroup.label}`}
                                >
                                  {tgtGroup.label}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Group Quick Place Button for active selection */}
              {selectedItemId && !disabled && (
                <button
                  type="button"
                  data-testid={`sorting-place-selected-${group.id}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    handlePlaceItem(selectedItemId, group.id);
                  }}
                  className="mt-4 w-full py-2.5 px-3 rounded-xl bg-surface hover:bg-primary hover:text-white text-ink border border-line text-xs font-extrabold transition-colors cursor-pointer min-h-[44px] flex items-center justify-center gap-1.5"
                >
                  <span>+</span>
                  <span>Place Selected Here</span>
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
