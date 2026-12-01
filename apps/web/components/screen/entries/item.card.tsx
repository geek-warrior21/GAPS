"use client";

import { entry } from "@gaps/registry/components/item.card";
import { ItemCardScreen } from "../components/ItemCardScreen";
import { bindScreenComponent } from "../bind";

export default bindScreenComponent(entry, ItemCardScreen);
