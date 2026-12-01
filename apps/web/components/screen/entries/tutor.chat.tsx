"use client";

import { entry } from "@gaps/registry/components/tutor.chat";
import { TutorChatScreen } from "../components/GameTutorScreens";
import { bindScreenComponent } from "../bind";

export default bindScreenComponent(entry, TutorChatScreen);
