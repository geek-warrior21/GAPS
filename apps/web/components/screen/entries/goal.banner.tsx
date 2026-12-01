"use client";

import { entry } from "@gaps/registry/components/goal.banner";
import { GoalBannerScreen } from "../components/FrameScreens";
import { bindScreenComponent } from "../bind";

export default bindScreenComponent(entry, GoalBannerScreen);
