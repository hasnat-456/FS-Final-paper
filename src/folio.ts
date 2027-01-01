// Archival decisions: a pure state machine with no transport or persistence.
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from "@nestjs/common";
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  Min,
} from "class-validator";
import { current } from "./catalogue";
import { Position, engineFor, say } from "./evidence";
export class Login {
  @IsIn(["curator", "examiner", "historian"]) name!: string;
  @IsString() @Length(8, 120) password!: string;
}
export class Command {
  @Matches(/^[A-Za-z0-9_-]{1,80}$/) key!: string;
  @IsInt() @Min(0) version!: number;
  @IsIn(["open", "authorise", "record", "revise", "submit", "publish"])
  action!: string;
  @IsOptional() @IsString() @Length(1, 40) test?: string;
  @IsOptional() @IsIn(["yes", "no", "blank"]) answer?: string;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}
export class Proposal {
  @IsString() @Length(1, 200) key!: string;
}
export type State = Position & {
  phase: string;
  version: number;
  pending: string;
};
const PAYLOAD: Record<string, string[]> = {
  open: [],
  authorise: ["test"],
  record: ["test", "answer"],
  revise: ["test", "answer", "reason"],
  submit: [],
  publish: [],
};
/** Data that does not belong to the selected action is malformed input. */
export function validatePayload(c: Command) {
  const allowed = PAYLOAD[c.action];
  for (const field of ["test", "answer", "reason"] as const) {
    if (c[field] !== undefined && !allowed.includes(field))
      throw new BadRequestException(`${field} does not belong to ${c.action}`);
    if (allowed.includes(field) && !c[field]?.trim())
      throw new BadRequestException(`${c.action} requires ${field}`);
  }
  if (c.action === "revise" && c.answer === "blank")
    throw new BadRequestException("A correction must be yes or no");
}
export function opening(pin: { collection?: string; model?: string } = {}) {
  const collection = pin.collection || current.collection,
    model = pin.model || current.model;
  return {
    phase: "Sealed",
    version: 0,
    pending: "",
    budget: engineFor({ collection, model }).c.budget,
    readings: [],
    collection,
    model,
  } as State;
}
export const roleFor = (action: string) =>
  action === "record" || action === "revise"
    ? "examiner"
    : action === "publish"
      ? "historian"
      : "curator";
export function decide(before: State, c: Command, actor: string) {
  if (actor !== roleFor(c.action))
    throw new ForbiddenException(
      `Only the ${roleFor(c.action)} may ${c.action}`,
    );
  if (c.version !== before.version)
    throw new ConflictException(
      `Version conflict: the folio is at version ${before.version}`,
    );
  validatePayload(c);
  const engine = engineFor(before);
  const s = structuredClone(before);
  if (
    (c.action === "authorise" || c.action === "revise") &&
    !engine.c.tests.some((t) => t.id === c.test)
  )
    throw new BadRequestException("Unknown inspection");
  if (s.phase === "Sealed" && c.action === "open") s.phase = "Study";
  else if (s.phase === "Study" && c.action === "authorise") {
    if (!engine.survivors(s.readings).length)
      throw new ConflictException(
        "The evidence is in conflict, so new inspections are suspended",
      );
    const t = engine.remaining(s).find((t) => t.id === c.test);
    if (!t)
      throw new ConflictException(
        "Inspection unavailable: it is used, unaffordable or needs a consumed patch",
      );
    s.pending = t.id;
    s.budget -= t.cost;
    s.phase = "Pending";
  } else if (s.phase === "Pending" && c.action === "record") {
    if (c.test !== s.pending)
      throw new ConflictException("The pending inspection is " + s.pending);
    if (c.answer === "blank" && s.readings.some((r) => r.answer === "blank"))
      throw new ConflictException("This folio already holds its one blank");
    s.readings.push({ test: s.pending, answer: c.answer!, revision: 1 });
    s.pending = "";
    s.phase = "Study";
  } else if (s.phase === "Study" && c.action === "revise") {
    const r = s.readings.find((x) => x.test === c.test);
    if (!r) throw new ConflictException(c.test + " has no reading to correct");
    if (r.answer === "blank")
      throw new ConflictException("A blank cannot become evidence");
    if (r.answer === c.answer)
      throw new ConflictException("A correction must change the answer");
    r.answer = c.answer!;
    r.revision++;
  } else if (c.action === "submit" && s.phase === "Study") s.phase = "Review";
  else if (c.action === "publish" && s.phase === "Review")
    s.phase = "Published";
  else throw new ConflictException(`Cannot ${c.action} a folio in ${s.phase}`);
  s.version++;
  return s;
}
/** The museum label: at most 90 words, about the documents only. */
export function label(s: State) {
  const e = engineFor(s),
    f = e.analyse(s.readings),
    x = e.explain(s.readings);
  const cite = (ids: string[]) =>
    ids
      .map((id) => {
        const t = e.c.tests.find((t) => t.id === id)!;
        return `${id} (${say(t)}: ${s.readings.find((r) => r.test === id)!.answer})`;
      })
      .join("; ");
  const end =
    "This describes what the documents say. It is not a verdict on the queen's conduct.";
  let text: string;
  if (f.verdict === "Disputed")
    text = `The two depositions remain disputed. One lawful arrangement places "not" in the queen's sentence and another places it in the warden's. Compare ${f.strongest.denial!.key} with ${f.strongest.affirmation!.key}.`;
  else if (f.verdict === "Conflict")
    text = `The readings cannot all be true of one pair of depositions. ${"core" in x && x.core?.set?.length ? "The conflict rests on " + cite(x.core.set) + "." : "The opening records already disagree."} No wording is supported.`;
  else {
    const ids = "minimum" in x ? x.minimum!.set! : [];
    text = `Every surviving arrangement of the depositions ${f.verdict === "Denied" ? "says the queen did not order" : "says the queen did order"} the gates opened. ${ids.length ? "Decisive evidence: " + cite(ids) + "." : "The strips and older catalogue cards suffice."}`;
  }
  const words = (text + " " + end).split(/\s+/);
  return words.length <= 90
    ? words.join(" ")
    : `Finding: ${f.verdict}. Evidence is listed in the archive record. ${end}`;
}
export function view(s: State) {
  const e = engineFor(s);
  return {
    ...s,
    available:
      s.phase === "Study" || s.phase === "Sealed"
        ? e.remaining(s).map((t) => t.id)
        : [],
    patches: e.patches(s),
    finding: e.analyse(s.readings),
    label: s.phase === "Published" ? label(s) : null,
  };
}
