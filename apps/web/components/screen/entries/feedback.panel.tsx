"use client";

import { entry } from "@gaps/registry/components/feedback.panel";
import { FeedbackPanelScreen } from "../components/InjectedScreens";
import { bindScreenComponent } from "../bind";

export default bindScreenComponent(entry, FeedbackPanelScreen);
