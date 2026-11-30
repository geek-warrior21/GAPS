import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const MediaImagePropsSchema = z
  .object({
    altText: z.string().min(1).optional(),
  })
  .strict();

export type MediaImageProps = z.infer<typeof MediaImagePropsSchema>;

export interface MediaImageContent {
  readonly assetId: string;
  readonly altText: string;
  readonly caption?: string;
  readonly variant?: "balance" | "compass" | "layers";
}

export const spec: ComponentSpec<MediaImageProps> = {
  id: "media.image",
  version: 1,
  role: "visual",
  plannable: true,
  props: MediaImagePropsSchema,
  knobs: {},
  refs: ["$media.<assetId>"],
  estSeconds: 15,
  modes: ["learn", "review", "explore"],
  subjects: "*",
  a11y: { needs: ["altText"] },
  fallbackId: "text.frame",
  status: "stable",
};

export const entry: RegisteredComponent<MediaImageProps> = {
  spec,
  purpose: "Curated static library diagram with required alt text (no external URLs)",
  fixtures: [
    {
      id: "balance-asset",
      label: "Balanced scale diagram",
      props: { altText: "A balanced two-pan scale holding equal weights." },
      content: {
        assetId: "asset_balance_scale",
        altText: "A balanced two-pan scale holding equal weights.",
        caption: "Both sides balance when quantities match.",
        variant: "balance",
      } satisfies MediaImageContent,
    },
    {
      id: "layers-asset",
      label: "Layered diagram asset",
      props: { altText: "Cross-section diagram showing three stacked layers." },
      content: {
        assetId: "asset_stacked_layers",
        altText: "Cross-section diagram showing three stacked layers.",
        caption: "Each layer sits neatly above the older one.",
        variant: "layers",
      } satisfies MediaImageContent,
    },
  ],
};
