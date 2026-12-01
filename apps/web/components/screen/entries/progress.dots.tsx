"use client";

import { entry } from "@gaps/registry/components/progress.dots";
import { ProgressDotsScreen } from "../components/InjectedScreens";
import { bindScreenComponent } from "../bind";

export default bindScreenComponent(entry, ProgressDotsScreen);
