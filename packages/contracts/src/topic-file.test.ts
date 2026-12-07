import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  TopicFileSchema,
  topicFileJsonSchema,
  topicFileProblems,
  topicFileSchemaErrors,
  type TopicFile,
} from "./topic-file";

const ROOT = path.resolve(__dirname, "../../..");
const EXAMPLE = path.join(ROOT, "content/catalog/examples/class-6-mensuration.json");
const SCHEMA_FILE = path.join(ROOT, "packages/contracts/schema/topic-file.schema.json");

const example = (): TopicFile =>
  TopicFileSchema.parse(JSON.parse(fs.readFileSync(EXAMPLE, "utf8")));

function errorsFor(mutate: (raw: Record<string, unknown>) => void): string[] {
  const raw = JSON.parse(fs.readFileSync(EXAMPLE, "utf8")) as Record<string, unknown>;
  mutate(raw);
  const parsed = TopicFileSchema.safeParse(raw);
  if (parsed.success) return [];
  return topicFileSchemaErrors(parsed.error, raw);
}

type Concepts = Array<Record<string, unknown> & { misconceptions: Array<Record<string, unknown>> }>;

describe("topic file (content standard v1)", () => {
  it("the authoring kit's example is a valid topic file with no topic-level problems", () => {
    const file = example();
    expect(file.concepts.map((c) => c.key)).toEqual(["perimeter", "area", "perimeter-or-area"]);
    expect(topicFileProblems(file)).toEqual([]);
  });

  it("schema errors are plain sentences naming the concept and piece", () => {
    expect(
      errorsFor((raw) => {
        delete (raw.concepts as Concepts)[1]!.misconceptions[0]!.refutation;
      }),
    ).toEqual(['concept 2 ("area") → misconception 1 ("ar-add") → "refutation" is missing.']);
    expect(
      errorsFor((raw) => {
        (raw.concepts as Concepts)[0]!.minutes = 20;
        raw.colour = "blue";
      }),
    ).toEqual([
      'concept 1 ("perimeter") → "minutes" must be one of 5, 10, 15.',
      'the file has a field the standard does not know: "colour".',
    ]);
    expect(
      errorsFor((raw) => {
        raw.concepts = (raw.concepts as Concepts).slice(0, 2);
      }),
    ).toEqual(['"concepts" needs at least 3 entries.']);
  });

  it("prerequisites must come first, exist, and stay within depth 4; objectives stay short", () => {
    const file = example();
    const [perimeter, area, choose] = file.concepts;
    const reordered: TopicFile = { ...file, concepts: [choose!, perimeter!, area!] };
    expect(topicFileProblems(reordered)).toEqual([
      'Concept 1 ("perimeter-or-area"): prerequisite "perimeter" comes later in the file. Put prerequisites first.',
      'Concept 1 ("perimeter-or-area"): prerequisite "area" comes later in the file. Put prerequisites first.',
    ]);
    const unknown: TopicFile = {
      ...file,
      concepts: [
        { ...perimeter!, prerequisites: ["volume", "topic:class-5-shapes", "MATH-FRAC-PART"] },
        area!,
        {
          ...choose!,
          objective:
            "I can tell, for any problem at all about shapes, whether it needs perimeter or area.",
        },
      ],
    };
    expect(topicFileProblems(unknown)).toEqual([
      'Concept 1 ("perimeter"): prerequisite "volume" is not a concept in this file.',
      'Concept 3 ("perimeter-or-area"): the objective has 16 words (at most 15).',
    ]);
    const chain = (key: string, prereq: string | null) => ({
      ...perimeter!,
      key,
      prerequisites: prereq ? [prereq] : [],
    });
    const deep: TopicFile = {
      ...file,
      concepts: [
        chain("a", null),
        chain("b", "a"),
        chain("c", "b"),
        chain("d", "c"),
        chain("e", "d"),
      ],
    };
    expect(topicFileProblems(deep)).toEqual([
      'Concept 5 ("e"): the prerequisite chain is 5 deep (at most 4).',
    ]);
  });

  it("house style applies to titles and objectives", () => {
    const file = example();
    const styled: TopicFile = {
      ...file,
      concepts: [
        { ...file.concepts[0]!, title: "Let's dive into perimeter" },
        ...file.concepts.slice(1),
      ],
    };
    expect(topicFileProblems(styled)).toEqual([
      'Concept 1 ("perimeter"): "dive into" is on the banned-phrase list; say it plainly.',
      'Concept 1 ("perimeter"): "let\'s dive" is on the banned-phrase list; say it plainly.',
    ]);
  });

  it("the committed JSON Schema is current (pnpm content:schema)", () => {
    const committed = JSON.parse(fs.readFileSync(SCHEMA_FILE, "utf8")) as unknown;
    expect(committed).toEqual(JSON.parse(JSON.stringify(topicFileJsonSchema())));
  });
});
