"use client";

import { entry } from "@gaps/registry/components/explain.rephrase";
import { ExplainRephraseScreen } from "../components/TeachScaffoldScreens";
import { bindScreenComponent } from "../bind";

export default bindScreenComponent(entry, ExplainRephraseScreen);
