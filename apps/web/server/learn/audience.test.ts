import { describe, expect, it } from "vitest";
import { audienceFor } from "@gaps/contracts";
import { toneForAudience } from "./audience";

/** E3.5 (B5): adults get plainer lines, no exclamation marks and small celebrations. */
describe("adult tone", () => {
  const today = { year: 2026, month: 12, day: 5 };

  it("bands: child under 13 (or may be, or unknown), teen 13–17, adult 18+", () => {
    expect(audienceFor({ birthYear: 2015, birthMonth: 1 }, today)).toBe("child");
    expect(audienceFor({ birthYear: 2013, birthMonth: 12 }, today)).toBe("child"); // 12 or 13
    expect(audienceFor({ birthYear: null, birthMonth: null }, today)).toBe("child");
    expect(audienceFor({ birthYear: 2011, birthMonth: 1 }, today)).toBe("teen");
    expect(audienceFor({ birthYear: 2008, birthMonth: 12 }, today)).toBe("teen"); // 17 or 18
    expect(audienceFor({ birthYear: 2000, birthMonth: 6 }, today)).toBe("adult");
  });

  it("tones celebrations, summaries and feedback for adults only; titles and other bands untouched", () => {
    const step = {
      step: {
        screen: {
          components: [
            {
              c: "celebrate.moment",
              props: { line: "Your hard work paid off!", intensity: "big", animate: true },
              content: { skillTitle: "Adding fractions!", sparksAwarded: 5 },
            },
            { c: "summary.card", props: { line: "Every try today moved your skill forward." } },
            { c: "feedback.panel", props: {}, content: { headline: "Nice thinking!" } },
            { c: "item.card", props: {}, content: { prompt: "What is 1/2 + 1/4!" } },
          ],
        },
      },
    };
    const adult = toneForAudience(step, "adult");
    const [cel, sum, fb, item] = adult.step.screen.components;
    expect(cel).toMatchObject({
      props: { line: "Your practice paid off.", intensity: "small", animate: true },
      content: { skillTitle: "Adding fractions!", sparksAwarded: 5 },
    });
    expect(sum!.props).toEqual({ line: "Good session. Your practice moved this skill forward." });
    expect(fb!.content).toEqual({ headline: "Nice thinking." });
    expect(item).toEqual(step.step.screen.components[3]);
    expect(toneForAudience(step, "teen")).toBe(step);
    expect(toneForAudience(step, "child")).toBe(step);
  });
});
