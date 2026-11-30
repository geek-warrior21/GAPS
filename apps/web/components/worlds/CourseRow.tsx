"use client";

import React from "react";
import type { CourseSummaryDto } from "@gaps/contracts";
import { WorldIcon } from "./WorldIcon";
import { resolveCategoryTone } from "./world-tokens";

export interface CourseRowProps {
  course: CourseSummaryDto;
  alreadyAdded?: boolean;
  disabled?: boolean;
  onAdd: (course: CourseSummaryDto) => void;
  className?: string;
}

/** Catalog course row inside /worlds/new Browse section. */
export function CourseRow({
  course,
  alreadyAdded = false,
  disabled = false,
  onAdd,
  className = "",
}: CourseRowProps) {
  const tone = resolveCategoryTone(course.categoryColour);

  return (
    <div
      data-testid={`course-row-${course.id}`}
      className={`rounded-[var(--radius-md)] border border-line bg-surface p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${className}`}
    >
      <div className="flex items-start gap-3 min-w-0">
        <span
          className={`w-10 h-10 rounded-[var(--radius-md)] border ${tone.iconBg} ${tone.border} ${tone.text} inline-flex items-center justify-center shrink-0 mt-0.5`}
        >
          <WorldIcon icon={course.icon} size={20} />
        </span>
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            {course.categoryTitle && (
              <span className={`font-body text-[12px] font-bold ${tone.text}`}>
                {course.categoryTitle}
              </span>
            )}
            <span className="font-body text-[12px] text-muted tabular-nums">
              {course.conceptCount} skills
            </span>
          </div>
          <h3 className="font-display font-bold text-[18px] leading-snug text-ink">
            {course.studentTitle}
          </h3>
          <p className="font-body text-[14px] text-muted">{course.description}</p>
        </div>
      </div>

      <button
        type="button"
        disabled={disabled}
        onClick={() => onAdd(course)}
        data-testid={`course-add-${course.id}`}
        className={`min-h-[44px] px-4 rounded-[var(--radius-md)] font-body text-[14px] font-bold shrink-0 transition-colors cursor-pointer disabled:opacity-50 ui-focus-ring ${
          alreadyAdded
            ? "bg-surface-2 border border-line text-ink hover:bg-primary-soft"
            : "bg-primary text-white hover:bg-primary-deep"
        }`}
      >
        {alreadyAdded ? "Open world" : "Add world"}
      </button>
    </div>
  );
}
