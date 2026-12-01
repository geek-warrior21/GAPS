"use client";

import { entry } from "@gaps/registry/components/nudge.toast";
import { NudgeToastScreen } from "../components/ReflectMetaScreens";
import { bindScreenComponent } from "../bind";

export default bindScreenComponent(entry, NudgeToastScreen);
