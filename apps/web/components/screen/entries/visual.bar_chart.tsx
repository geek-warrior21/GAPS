"use client";

import { entry } from "@gaps/registry/components/visual.bar_chart";
import { VisualBarChartScreen } from "../components/VisualScreens";
import { bindScreenComponent } from "../bind";

export default bindScreenComponent(entry, VisualBarChartScreen);
