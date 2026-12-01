"use client";

import { entry } from "@gaps/registry/components/input.number";
import { InputNumberScreen } from "../components/InputScreens";
import { bindScreenComponent } from "../bind";

export default bindScreenComponent(entry, InputNumberScreen);
