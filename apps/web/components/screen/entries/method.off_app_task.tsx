"use client";

import { entry } from "@gaps/registry/components/method.off_app_task";
import { MethodOffAppTaskScreen } from "../components/MethodV2Screens";
import { bindScreenComponent } from "../bind";

export default bindScreenComponent(entry, MethodOffAppTaskScreen);
