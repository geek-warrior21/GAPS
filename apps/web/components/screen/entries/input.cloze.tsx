"use client";

import { entry } from "@gaps/registry/components/input.cloze";
import { InputClozeScreen } from "../components/InputScreens";
import { bindScreenComponent } from "../bind";

export default bindScreenComponent(entry, InputClozeScreen);
