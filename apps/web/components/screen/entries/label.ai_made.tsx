"use client";

import { entry } from "@gaps/registry/components/label.ai_made";
import { LabelAiMadeScreen } from "../components/InjectedScreens";
import { bindScreenComponent } from "../bind";

export default bindScreenComponent(entry, LabelAiMadeScreen);
