"use client";

import React from "react";
import type {
  CircuitSimulation,
  FractionStripSimulation,
  NumberLineActivityConfig,
  NumberLineSimulation,
  SortingActivityConfig,
} from "@gaps/contracts";
import { CircuitSimulatorWidget } from "./CircuitSimulatorWidget";
import { FractionStripWidget } from "./FractionStripWidget";
import { NumberLineWidget } from "./NumberLineWidget";
import { SortingWidget } from "./SortingWidget";

export type SandboxBlock =
  | {
      readonly id: string;
      readonly type: "sandbox.fraction_strip";
      readonly props: {
        config: FractionStripSimulation;
        currentParts: number;
        currentShaded: number;
        onChangeParts?: (parts: number) => void;
        onChangeShaded?: (shaded: number) => void;
        readOnly?: boolean;
      };
    }
  | {
      readonly id: string;
      readonly type: "sandbox.circuit_loop";
      readonly props: {
        config: CircuitSimulation;
        switchState: "open" | "closed";
        wireConnected: boolean;
        onToggleSwitch?: () => void;
        onToggleWire?: () => void;
        readOnly?: boolean;
      };
    }
  | {
      readonly id: string;
      readonly type: "sandbox.number_line";
      readonly props: {
        config: NumberLineActivityConfig | (NumberLineSimulation & { type?: "number_line" });
        currentPosition: number;
        hops: number[];
        onPositionChange: (
          newPosition: number,
          direction: "left" | "right" | "jump" | "reset",
        ) => void;
        disabled?: boolean;
      };
    }
  | {
      readonly id: string;
      readonly type: "sandbox.sorting";
      readonly props: {
        config: SortingActivityConfig;
        placements: Record<string, string>;
        onPlacementsChange: (placements: Record<string, string>) => void;
        disabled?: boolean;
      };
    };

export const SANDBOX_ELEMENT_REGISTRY = {
  "sandbox.fraction_strip": FractionStripWidget,
  "sandbox.circuit_loop": CircuitSimulatorWidget,
  "sandbox.number_line": NumberLineWidget,
  "sandbox.sorting": SortingWidget,
} as const;

export function SandboxElementRenderer({ block }: { block: SandboxBlock }) {
  switch (block.type) {
    case "sandbox.fraction_strip":
      return <FractionStripWidget {...block.props} />;
    case "sandbox.circuit_loop":
      return <CircuitSimulatorWidget {...block.props} />;
    case "sandbox.number_line":
      return <NumberLineWidget {...block.props} />;
    case "sandbox.sorting":
      return <SortingWidget {...block.props} />;
  }
}
