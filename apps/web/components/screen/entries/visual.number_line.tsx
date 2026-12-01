"use client";

import { entry } from "@gaps/registry/components/visual.number_line";
import { VisualNumberLineScreen } from "../components/VisualScreens";
import { bindScreenComponent } from "../bind";

export default bindScreenComponent(entry, VisualNumberLineScreen);
