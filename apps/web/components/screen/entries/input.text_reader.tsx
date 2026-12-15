"use client";

import { entry } from "@gaps/registry/components/input.text_reader";
import { InputTextReaderScreen } from "../components/MethodV2Screens";
import { bindScreenComponent } from "../bind";

export default bindScreenComponent(entry, InputTextReaderScreen);
