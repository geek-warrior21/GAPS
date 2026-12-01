"use client";

import { entry } from "@gaps/registry/components/help.row";
import { HelpRowScreen } from "../components/HelpRowScreen";
import { bindScreenComponent } from "../bind";

export default bindScreenComponent(entry, HelpRowScreen);
