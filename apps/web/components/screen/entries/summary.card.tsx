"use client";

import { entry } from "@gaps/registry/components/summary.card";
import { SummaryCardScreen } from "../components/ReflectMetaScreens";
import { bindScreenComponent } from "../bind";

export default bindScreenComponent(entry, SummaryCardScreen);
