"use client";

import { entry } from "@gaps/registry/components/input.multi_select";
import { InputMultiSelectScreen } from "../components/InputScreens";
import { bindScreenComponent } from "../bind";

export default bindScreenComponent(entry, InputMultiSelectScreen);
