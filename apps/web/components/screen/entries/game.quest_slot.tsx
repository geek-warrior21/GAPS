"use client";

import { entry } from "@gaps/registry/components/game.quest_slot";
import { GameQuestSlotScreen } from "../components/GameTutorScreens";
import { bindScreenComponent } from "../bind";

export default bindScreenComponent(entry, GameQuestSlotScreen);
