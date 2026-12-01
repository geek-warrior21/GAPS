"use client";

import { entry } from "@gaps/registry/components/game.boss";
import { GameBossScreen } from "../components/GameTutorScreens";
import { bindScreenComponent } from "../bind";

export default bindScreenComponent(entry, GameBossScreen);
