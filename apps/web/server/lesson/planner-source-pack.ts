import type { SyntheticLearnerProfile } from "@gaps/contracts";

export interface ObjectiveSourcePack {
  objectiveId: string;
  subject: "maths" | "science";
  grade: number;
  title: string;
  strand: string;
  coreConcepts: string[];
  prerequisites: string[];
  cataloguedMisconceptions: Array<{
    id: string;
    name: string;
    description: string;
    indicator: string;
    remediationStrategy: string;
  }>;
  groundedMetaphors: string[];
  supportedSimulation: "fraction_strip" | "circuit_loop";
}

export const OBJECTIVE_SOURCE_PACKS: Record<string, ObjectiveSourcePack> = {
  "MATH-FRAC-PART": {
    objectiveId: "MATH-FRAC-PART",
    subject: "maths",
    grade: 6,
    title: "Fractions: Parts of a Whole (Numerator and Denominator)",
    strand: "fractions",
    coreConcepts: [
      "A fraction represents parts of an equal-sized whole",
      "Denominator (bottom number) specifies the total number of equal parts into which the whole is divided",
      "Numerator (top number) specifies how many of those equal parts are chosen or considered",
      "Equal partition size is mandatory; unequal divisions do not form valid fractions",
    ],
    prerequisites: ["Whole number counting", "Basic division and sharing equally"],
    cataloguedMisconceptions: [
      {
        id: "REV",
        name: "Numerator/Denominator Reversal",
        description:
          "Inverting numerator and denominator (e.g. writing 4/3 instead of 3/4 when 3 parts out of 4 are shaded).",
        indicator: "Student writes the total parts on top and shaded parts on bottom.",
        remediationStrategy:
          "Ground the denominator in total slices first before counting chosen parts.",
      },
      {
        id: "WHOLE",
        name: "Whole Number Fraction Bias",
        description:
          "Treating numerator and denominator as two independent disconnected whole numbers (e.g. seeing 3/4 as '3' and '4').",
        indicator: "Comparing fractions by comparing top numbers alone or bottom numbers alone.",
        remediationStrategy:
          "Visual strip models showing fraction as a single measure on the number line.",
      },
    ],
    groundedMetaphors: [
      "Sharing a round roti or paratha into equal quarter slices",
      "Breaking a rectangular chocolate bar into equal blocks",
      "Water bottle markings divided into equal decilitre marks",
    ],
    supportedSimulation: "fraction_strip",
  },
  "MATH-FRAC-EQUIV": {
    objectiveId: "MATH-FRAC-EQUIV",
    subject: "maths",
    grade: 6,
    title: "Equivalent Fractions: Equal Value Representation",
    strand: "fractions",
    coreConcepts: [
      "Fractions with different numerators and denominators can represent the exact same portion of a whole",
      "Multiplying or dividing both numerator and denominator by the same non-zero integer yields an equivalent fraction (multiplying by 1)",
      "Area coverage remains identical even as the count of subdivisions increases",
    ],
    prerequisites: ["MATH-FRAC-PART", "Basic multiplication and division tables"],
    cataloguedMisconceptions: [
      {
        id: "ADD_NUM_DEN",
        name: "Additive Equivalence Error",
        description:
          "Believing that adding the same number to numerator and denominator creates an equivalent fraction (e.g., 1/2 = 2/3).",
        indicator: "Student adds +1/+1 instead of multiplying by n/n.",
        remediationStrategy: "Overlay strip models showing that 2/3 is strictly larger than 1/2.",
      },
    ],
    groundedMetaphors: [
      "Cutting 1 large pizza slice (1/2) into 2 smaller slices (2/4)",
      "Two runners on parallel tracks covering the exact same distance",
    ],
    supportedSimulation: "fraction_strip",
  },
  "SCI-ELEC-CIRCUITS": {
    objectiveId: "SCI-ELEC-CIRCUITS",
    subject: "science",
    grade: 6,
    title: "Electric Current & Simple Circuits",
    strand: "electricity",
    coreConcepts: [
      "Electric current requires an unbroken, closed conductive loop connecting both battery terminals through a load",
      "A switch is a physical control mechanism that introduces or closes an air gap in the circuit",
      "Air is an electrical insulator at standard low voltages; electrons cannot jump an open air gap",
      "A break anywhere in the loop stops electric current everywhere in that loop",
    ],
    prerequisites: ["Familiarity with battery-operated torches and switches"],
    cataloguedMisconceptions: [
      {
        id: "AIR_GAP",
        name: "Air Gap Jump Misconception",
        description:
          "Believing that electricity jumps through the open switch air gap because the battery is still attached.",
        indicator: "Student predicts bulb will glow even when switch is in the OPEN position.",
        remediationStrategy:
          "Visualizing the air gap in a circuit simulation as a complete barrier to charge flow.",
      },
      {
        id: "SINGLE_WIRE",
        name: "Single Wire Supply Error",
        description:
          "Thinking current flows out of a single battery terminal like water from a tap, requiring only one wire.",
        indicator:
          "Predicting a bulb will glow with only one wire attached to the positive terminal.",
        remediationStrategy:
          "Tracing the return path to the negative terminal as mandatory for electrical circulation.",
      },
    ],
    groundedMetaphors: [
      "Torch switch mechanism bridging internal metal strips",
      "Toy car circular train track: a missing rail section stops the train immediately",
      "Bicycle chain: must be connected in a full loop around both gears to transmit force",
    ],
    supportedSimulation: "circuit_loop",
  },
  "SCI-ELEC-CONDUCTORS": {
    objectiveId: "SCI-ELEC-CONDUCTORS",
    subject: "science",
    grade: 6,
    title: "Electrical Conductors & Insulators",
    strand: "electricity",
    coreConcepts: [
      "Conductors are materials (mostly metals) with mobile charges that permit electric current to flow through them",
      "Insulators (rubber, plastics, wood, glass) tightly bind electrons, preventing charge movement",
      "Electric safety cords combine copper metal conductors inside with plastic insulators outside",
    ],
    prerequisites: ["SCI-ELEC-CIRCUITS"],
    cataloguedMisconceptions: [
      {
        id: "ALL_SOLIDS",
        name: "Solid State Conductivity Fallacy",
        description:
          "Assuming that all solid, rigid objects (such as plastic or wood) conduct electricity like metal.",
        indicator: "Classifying a plastic ruler or wooden chopstick as a conductor.",
        remediationStrategy: "Bench test simulation replacing circuit gap with various materials.",
      },
    ],
    groundedMetaphors: [
      "Power cord copper core and PVC plastic skin",
      "Electrician safety rubber gloves protecting hands from conductive live wires",
    ],
    supportedSimulation: "circuit_loop",
  },
};

export const SUPPORTED_ACTIVITY_CATALOGUE = `
SUPPORTED ACTIVITY SPECIFICATIONS (Version 1.0):

1. "intro"
   - Teaching purpose: Conceptual grounding, concise direct instruction, real-world framing or summary.
   - Parameter limits:
     - headline: string (max 90 chars)
     - body: string (max 900 chars, plain text)
     - hookQuestion?: string (max 400 chars)
   - Learner actions: Reads text card; acknowledges to proceed.
   - Evidence produced: None (instructional only; zero belief evidence).
   - Prerequisites: None.

2. "predict_and_observe"
   - Teaching purpose: Testing an idea, eliciting intuition and confronting misconceptions before observation.
   - Parameter limits:
     - prompt: string (max 400 chars)
     - predictionChoices: Array<{ id: string, text: string, isExpected?: boolean, revealNote?: string }> (2 to 4 choices, EXACTLY ONE isExpected: true)
     - simulation?: (fraction_strip, circuit_loop, or number_line)
     - observationReveal:
       - expectedObservation: string (max 500 chars)
       - explanation: string (max 500 chars)
     - remediation?: (optional remediation branch for incorrect predictions)
   - Learner actions: Evaluates choices, selects one prediction, reveals observation and explanation.
   - Evidence produced: None (zero belief evidence; soft teaching clue only, never marks an error or establishes mastery).
   - Prerequisites: None.

3. "interactive_manipulation"
   - Teaching purpose: Hands-on parameter manipulation in a verified simulation environment.
   - Parameter limits:
     - simulation:
       a) fraction_strip: initialParts (1 to 12), initialShaded (0 to initialParts), minParts (>= 1), maxParts (<= 12), instruction
       b) circuit_loop: initialSwitchState ("open" | "closed"), initialWireConnected, hasBattery, hasBulb, conductiveObject, instruction
       c) number_line: start (integer), min (>=-50), max (<= 50, > min), stepSize (1), allowedMovement ("both" | "right_only" | "left_only"), target?, instruction
   - Learner actions: Adjusts simulation parameters directly.
   - Evidence produced: None (exploratory).
   - Prerequisites: Simulation kind must be supported for the objective.

4. "guided_practice"
   - Teaching purpose: Goal-directed practice and parameter tuning in a verified simulation.
   - Parameter limits:
     - prompt: string (max 400 chars)
     - simulation: (fraction_strip, circuit_loop, or number_line)
     - targetCriteria: { property: string, expectedValue: string }
     - successFeedback: string (max 500 chars)
     - retryFeedback: string (max 500 chars)
   - Learner actions: Manipulates simulation to reach target criteria.
   - Evidence produced: Assisted practice check.
   - Prerequisites: Simulation kind must be supported for the objective.

5. "independent_check"
   - Teaching purpose: Targeted assessment of a specific objective or concept application. Graded by server.
   - Parameter limits:
     - conceptId: string
     - prompt: string (max 400 chars)
     - questionType: "choice" | "number" | "fraction"
     - choices: Array<{ id: string, text: string }> (for choice type, 2 to 5 choices)
     - correctAnswer: string (must match a choice id or exact numeric value)
     - explanation: string (max 500 chars)
   - Learner actions: Selects choice or enters numeric answer; submits for evaluation.
   - Evidence produced: Practice check attempt (unassisted or assisted; counted as practice, never unverified mastery).
   - Prerequisites: Tested concept must have been introduced or explored earlier.

6. "number_line"
   - Teaching purpose: Spatial reasoning about position, ordered magnitude, continuous scale, distance, directed movement (left/right, positive/negative), and change/operations as shifts.
   - Parameter limits:
     - start: number (integer)
     - min: number (integer)
     - max: number (integer, min < max, max - min <= 40)
     - stepSize: number (positive integer, default 1)
     - allowedMovement: "both" | "right_only" | "left_only"
     - target?: number (optional integer in [min, max])
     - prompt: string (max 400 chars)
     - question?: string (max 400 chars)
     - questionType: "choice" | "number"
     - choices?: Array<{ id: string, text: string }> (2 to 5)
     - correctAnswer: string
     - explanation: string (max 500 chars)
   - Learner actions: Steps left or right in visible unit hops using clicks, touch, or arrow keys; observes hops and landing point; answers where they landed.
   - Evidence produced: Practice attempt when action is independent_check (unassisted or assisted); zero evidence when exploratory.
   - Prerequisites: Objective involves numbers, integers, signs, order, distance, or change (addition/subtraction as movement).

7. "sorting"
   - Teaching purpose: Classification, property-based grouping, distinguishing category boundaries, and sorting examples vs non-examples.
   - Parameter limits:
     - prompt: string (max 400 chars)
     - groups: Array<{ id: string, label: string, description?: string }> (2 to 5 groups)
     - items: Array<{ id: string, text: string, hint?: string }> (2 to 12 items)
     - correctMapping: Record<string, string> (map of itemId to groupId)
     - explanation: string (max 500 chars)
     - itemFeedback?: Record<string, string> (optional item-level reconsider hints)
   - Learner actions: Assigns items to groups using click, drag, or keyboard buttons; reconsiders placement; submits for server feedback.
   - Evidence produced: Practice attempt when action is independent_check (unassisted or assisted); zero evidence when exploratory.
   - Prerequisites: Objective involves categorical distinctions, states of matter, properties of materials, classification, or partitioning concepts.

8. "stopping_point"
   - Teaching purpose: Bounded pause or consolidation after a practice round.
   - Parameter limits:
     - headline: string
     - body: string
     - recommendation: string
     - keyTakeaways: string[]
   - Learner actions: Acknowledges pause or session end.
   - Evidence produced: None.
   - Prerequisites: Handled by server when step cap or mastery streak is reached.

SELECTION PRINCIPLES:
- Match components based on teaching capabilities:
  * Number lines support position, distance, sign, and directional change/translation.
  * Sorting supports classification, grouping by properties, and category boundaries.
  * Predictions support testing an idea, confronting intuition, and hypothesis formation before observation.
  * Intro cards support direct conceptual grounding, framing, and concise explanations.
- Never repeat an equivalent explanation or question immediately after "Show me another way." Switch representation.
`;

export function buildPlannerPrompt(params: {
  sourcePack: ObjectiveSourcePack;
  learnerProfile: SyntheticLearnerProfile;
}): string {
  const { sourcePack, learnerProfile } = params;

  return `You are an expert curriculum and pedagogical AI designer for Class 6 school students.
Design a complete, version 1.0 JSON lesson plan for:
Objective: ${sourcePack.title} (${sourcePack.objectiveId})
Subject: ${sourcePack.subject} (Class ${sourcePack.grade})
Strand: ${sourcePack.strand}

SYNTHETIC LEARNER PROFILE:
- Type: ${learnerProfile.profileType}
- Prior Mastery: ${learnerProfile.priorMastery}
${learnerProfile.namedMisconception ? `- Active Misconception to address: ${learnerProfile.namedMisconception}` : ""}
${learnerProfile.notes ? `- Pedagogical Notes: ${learnerProfile.notes}` : ""}

CURATED DOMAIN SOURCE PACK:
Core Concepts:
${sourcePack.coreConcepts.map((c) => `- ${c}`).join("\n")}

Grounded Metaphors:
${sourcePack.groundedMetaphors.map((m) => `- ${m}`).join("\n")}

Catalogued Misconceptions:
${sourcePack.cataloguedMisconceptions.map((m) => `- ${m.id} (${m.name}): ${m.description} | Remediation: ${m.remediationStrategy}`).join("\n")}

${SUPPORTED_ACTIVITY_CATALOGUE}

PEDAGOGICAL INSTRUCTIONS BASED ON PROFILE:
${
  learnerProfile.profileType === "struggling"
    ? `The student is struggling with misconception "${learnerProfile.namedMisconception ?? "concept confusion"}".
You MUST structure the lesson with:
1. An intuitive real-world intro targeting the misconception.
2. A hands-on interactive simulation.
3. A predict_and_observe activity targeting this specific error with an authored remediation branch.
4. Scaffolded guided practice.
5. Independent verification check.`
    : learnerProfile.profileType === "ready_for_challenge"
      ? `The student is ready for a challenge and already understands basic definitions.
You MUST structure the lesson with:
1. A concise, real-world context intro with high-level inquiry.
2. A guided practice challenge requiring multi-step configuration or deeper verification.
3. Two independent checks testing boundary cases or transfer problems.
Avoid remedial hand-holding.`
      : `The student is a new learner encountering this topic for the first time.
You MUST structure the lesson with:
1. A warm, engaging real-world context intro.
2. Free exploration with the interactive simulation.
3. A simple predict-and-observe challenge.
4. Guided practice reinforcing foundational success.
5. A clear independent check.`
}

CRITICAL RULES:
- version MUST be "1.0".
- Output valid JSON conforming to LessonPlan schema.
- All simulation properties must strictly adhere to the supported ranges.
- Independent checks must have choices and a correctAnswer that exactly matches one choice ID.
`;
}
