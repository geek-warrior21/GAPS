"use client";

import { entry } from "@gaps/registry/components/visual.timeline";
import { VisualTimelineScreen } from "../components/VisualScreens";
import { bindScreenComponent } from "../bind";

export default bindScreenComponent(entry, VisualTimelineScreen);
