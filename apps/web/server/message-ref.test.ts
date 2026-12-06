import { describe, expect, it } from "vitest";
import { CreateWorldResponseSchema, SolveTurnResponseSchema } from "@gaps/contracts";
import { messageText } from "@/components/common/message-text";
import audience from "@/messages/groups/audience.json";
import openTopic from "@/messages/groups/openTopic.json";
import solve from "@/messages/groups/solve.json";
import { TOPIC_GATE_REFS } from "./copy";
import { restrictedTopicRef } from "./learn/audience";
import { messageRef, refText } from "./message-ref";

/** Session 9: the gate line and Solve notices travel as en.json keys; the screen renders them. */
describe("success messages are keys", () => {
  it("each gate line and Solve notice renders on the screen as the text the server sent", () => {
    const groups = { audience, openTopic, solve };
    const refs = [
      TOPIC_GATE_REFS.blocked,
      TOPIC_GATE_REFS.not_a_topic,
      TOPIC_GATE_REFS.safety_concern,
      restrictedTopicRef("teen"),
      restrictedTopicRef("adult"),
      messageRef("solve.chat.notSent"),
      messageRef("solve.chat.offTopic"),
    ];
    for (const ref of refs) {
      expect(messageText(ref, groups, "fallback")).toBe(refText(ref));
    }
    // Parameters fill in on the screen too; the key itself is not text.
    expect(TOPIC_GATE_REFS.not_a_topic.params).toHaveProperty("examples");
    expect(messageText(TOPIC_GATE_REFS.not_a_topic, groups, "")).not.toContain("{examples}");

    const gated = CreateWorldResponseSchema.parse({
      gated: true,
      checkId: "chk_1",
      outcome: "blocked",
      message: refText(TOPIC_GATE_REFS.blocked),
      messageRef: TOPIC_GATE_REFS.blocked,
      offerSolveWithMe: false,
    });
    expect(gated.gated && gated.messageRef.key).toBe("openTopic.gateBlocked");
    const turn = SolveTurnResponseSchema.parse({
      mode: "chat",
      message: null,
      stepType: null,
      canReveal: false,
      closed: false,
      notice: refText(TOPIC_GATE_REFS.safety_concern),
      noticeRef: TOPIC_GATE_REFS.safety_concern,
    });
    expect(turn.noticeRef?.key).toBe("openTopic.gateSafetyConcern");
    expect(() => messageRef("openTopic.noSuchLine")).toThrow("openTopic.noSuchLine");
  });
});
