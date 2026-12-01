"use client";

import { entry } from "@gaps/registry/components/worked_example.stepper";
import { WorkedExampleStepperScreen } from "../components/TeachScaffoldScreens";
import { bindScreenComponent } from "../bind";

export default bindScreenComponent(entry, WorkedExampleStepperScreen);
