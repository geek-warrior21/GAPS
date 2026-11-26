"use client";

import React from "react";
import type { CircuitSimulation } from "@gaps/contracts";

interface CircuitSimulatorWidgetProps {
  config: CircuitSimulation;
  switchState: "open" | "closed";
  wireConnected: boolean;
  onToggleSwitch?: () => void;
  onToggleWire?: () => void;
  readOnly?: boolean;
}

function BulbStatusIcon({ lit }: { lit: boolean }) {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path
        d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"
        fill={lit ? "currentColor" : "none"}
        fillOpacity={lit ? 0.25 : 0}
      />
      <path d="M9 18h6" />
      <path d="M10 22h4" />
    </svg>
  );
}

export function CircuitSimulatorWidget({
  config,
  switchState,
  wireConnected,
  onToggleSwitch,
  onToggleWire,
  readOnly = false,
}: CircuitSimulatorWidgetProps) {
  // Determine if electric current can complete the loop
  const isObjectConductor =
    config.conductiveObject === "none" || config.conductiveObject === "copper_key";
  const isCircuitClosed =
    switchState === "closed" &&
    wireConnected &&
    config.hasBattery &&
    config.hasBulb &&
    isObjectConductor;

  return (
    <div
      data-testid="circuit-workbench-widget"
      className="p-5 md:p-6 bg-surface rounded-[28px] border border-line space-y-5"
    >
      {/* Top Status Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-line">
        <div className="flex items-center gap-3">
          <div
            className={`w-12 h-12 rounded-[var(--radius-md)] flex items-center justify-center transition-all motion-reduce:transition-none ${
              isCircuitClosed
                ? "bg-honey text-honey-ink shadow-[0_0_20px_var(--honey)]"
                : "bg-surface-2 text-muted border border-line"
            }`}
          >
            <BulbStatusIcon lit={isCircuitClosed} />
          </div>

          <div>
            <span className="block font-body text-[13px] font-semibold text-muted">
              Circuit status
            </span>
            <h4 className="font-display font-bold text-ink text-[18px]">
              {isCircuitClosed ? "Complete closed loop" : "Open circuit"}
            </h4>
            <p className="font-body text-[14px] text-muted">
              {isCircuitClosed
                ? "Complete conducting path: electric current flows through the bulb."
                : switchState === "open"
                  ? "The switch is open, leaving an air gap that breaks the loop."
                  : config.conductiveObject === "rubber_eraser"
                    ? "The rubber eraser blocks electric current from crossing."
                    : "Wire is disconnected, so the loop is broken."}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span
            data-testid="circuit-status-badge"
            className={`px-3.5 py-1.5 rounded-full font-body text-[13px] font-bold border ${
              isCircuitClosed
                ? "bg-green-soft text-green-ink border-green-line"
                : "bg-honey-soft text-honey-ink border-honey-lip"
            }`}
          >
            {isCircuitClosed ? "Circuit closed" : "Circuit open"}
          </span>
        </div>
      </div>

      {/* Visual Circuit Board Diagram */}
      <div className="relative w-full h-64 bg-ink rounded-[var(--radius-lg)] p-4 overflow-hidden border-2 border-primary-deep flex items-center justify-center">
        <svg
          viewBox="0 0 500 240"
          className="w-full h-full max-w-lg select-none"
          xmlns="http://www.w3.org/2000/svg"
        >
          {/* Circuit Loop Wires */}
          <path
            d="M 120 60 L 380 60 L 380 180 L 120 180 Z"
            fill="none"
            stroke={isCircuitClosed ? "var(--honey)" : "var(--muted)"}
            strokeWidth="6"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={isCircuitClosed ? "transition-colors duration-300" : ""}
          />

          {/* Animated Electron Current Flow when closed */}
          {isCircuitClosed && (
            <path
              d="M 120 60 L 380 60 L 380 180 L 120 180 Z"
              fill="none"
              stroke="var(--surface)"
              strokeWidth="3"
              strokeDasharray="8 12"
              className="animate-dash"
            >
              <animate
                attributeName="stroke-dashoffset"
                values="0;-100"
                dur="2s"
                repeatCount="indefinite"
              />
            </path>
          )}

          {/* 1. Battery (Left side: 120, 120) */}
          <g transform="translate(90, 95)">
            <rect
              x="0"
              y="0"
              width="60"
              height="50"
              rx="6"
              fill="var(--ink)"
              stroke="var(--line)"
              strokeWidth="2"
            />
            <rect x="22" y="-8" width="16" height="8" rx="2" fill="var(--orange)" />
            <text
              x="30"
              y="16"
              fill="var(--orange)"
              fontSize="12"
              fontWeight="bold"
              textAnchor="middle"
            >
              +
            </text>
            <text
              x="30"
              y="36"
              fill="var(--line)"
              fontSize="10"
              fontWeight="bold"
              textAnchor="middle"
            >
              1.5V
            </text>
            <text
              x="30"
              y="47"
              fill="var(--muted)"
              fontSize="11"
              fontWeight="bold"
              textAnchor="middle"
            >
              −
            </text>
          </g>

          {/* 2. Bulb (Right side: 380, 120) */}
          <g transform="translate(380, 120)">
            {isCircuitClosed && (
              <circle
                cx="0"
                cy="0"
                r="45"
                fill="var(--honey-soft)"
                opacity="0.35"
                className="animate-pulse motion-reduce:animate-none"
              />
            )}
            <circle
              cx="0"
              cy="0"
              r="24"
              fill={isCircuitClosed ? "var(--honey)" : "var(--ink)"}
              stroke="var(--line)"
              strokeWidth="2.5"
            />
            <path
              d="M -8 10 L -4 -6 L 0 4 L 4 -6 L 8 10"
              fill="none"
              stroke={isCircuitClosed ? "var(--honey-deep)" : "var(--muted)"}
              strokeWidth="2"
            />
            <rect x="-10" y="24" width="20" height="10" fill="var(--line)" rx="2" />
            <text
              x="0"
              y="-30"
              fill={isCircuitClosed ? "var(--honey)" : "var(--muted)"}
              fontSize="11"
              fontWeight="bold"
              textAnchor="middle"
            >
              {isCircuitClosed ? "Bulb glowing" : "Bulb off"}
            </text>
          </g>

          {/* 3. Switch (Top wire: center at 250, 60) */}
          <g transform="translate(220, 60)">
            <circle cx="0" cy="0" r="5" fill="var(--line)" stroke="var(--ink)" strokeWidth="2" />
            <circle cx="60" cy="0" r="5" fill="var(--line)" stroke="var(--ink)" strokeWidth="2" />

            {switchState === "closed" ? (
              <line
                x1="0"
                y1="0"
                x2="60"
                y2="0"
                stroke="var(--green)"
                strokeWidth="5"
                strokeLinecap="round"
              />
            ) : (
              <line
                x1="0"
                y1="0"
                x2="50"
                y2="-28"
                stroke="var(--orange)"
                strokeWidth="5"
                strokeLinecap="round"
              />
            )}

            <text
              x="30"
              y="-32"
              fill={switchState === "closed" ? "var(--green)" : "var(--orange)"}
              fontSize="11"
              fontWeight="bold"
              textAnchor="middle"
            >
              Switch: {switchState}
            </text>
          </g>

          {/* 4. Bottom Test Object / Gap (Center at 250, 180) */}
          {config.conductiveObject !== "none" && (
            <g transform="translate(220, 180)">
              <circle cx="0" cy="0" r="5" fill="var(--line)" />
              <circle cx="60" cy="0" r="5" fill="var(--line)" />

              {config.conductiveObject === "copper_key" ? (
                <g transform="translate(10, -10)">
                  <rect
                    x="0"
                    y="5"
                    width="40"
                    height="10"
                    rx="3"
                    fill="var(--honey-deep)"
                    stroke="var(--honey-ink)"
                  />
                  <circle cx="5" cy="10" r="8" fill="var(--honey-deep)" stroke="var(--honey-ink)" />
                  <circle cx="5" cy="10" r="3" fill="var(--ink)" />
                  <text
                    x="20"
                    y="30"
                    fill="var(--honey-soft)"
                    fontSize="10"
                    fontWeight="bold"
                    textAnchor="middle"
                  >
                    Copper key (metal)
                  </text>
                </g>
              ) : (
                <g transform="translate(10, -10)">
                  <rect
                    x="0"
                    y="0"
                    width="40"
                    height="20"
                    rx="4"
                    fill="var(--orange)"
                    stroke="var(--orange-soft)"
                  />
                  <text
                    x="20"
                    y="32"
                    fill="var(--orange-soft)"
                    fontSize="10"
                    fontWeight="bold"
                    textAnchor="middle"
                  >
                    Rubber eraser (insulator)
                  </text>
                </g>
              )}
            </g>
          )}
        </svg>
      </div>

      {/* Control Buttons */}
      {!readOnly && (
        <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-line">
          <div className="space-y-0.5">
            <span className="block font-body text-[13px] font-semibold text-muted">
              Switch and wire controls
            </span>
            <p className="font-body text-[14px] text-ink font-medium">
              Tap the button to test whether the loop is closed or open.
            </p>
          </div>

          <div className="flex items-center gap-3">
            {onToggleSwitch && (
              <button
                type="button"
                data-testid="toggle-circuit-switch"
                onClick={onToggleSwitch}
                className={`min-h-[44px] px-5 py-2 rounded-[var(--radius-md)] font-body font-bold text-[14px] transition-colors flex items-center gap-2 cursor-pointer ui-focus-ring ${
                  switchState === "open"
                    ? "bg-primary text-white hover:bg-primary-deep ui-btn-primary"
                    : "bg-surface text-ink border-2 border-line hover:bg-surface-2"
                }`}
              >
                <span>{switchState === "open" ? "Close switch" : "Open switch"}</span>
              </button>
            )}

            {onToggleWire && (
              <button
                type="button"
                data-testid="toggle-circuit-wire"
                onClick={onToggleWire}
                className="min-h-[44px] px-4 py-2 bg-surface hover:bg-surface-2 text-ink border-2 border-line rounded-[var(--radius-md)] font-body font-bold text-[14px] cursor-pointer ui-focus-ring"
              >
                {wireConnected ? "Disconnect wire" : "Reconnect wire"}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
