import { z } from "zod";
import { CROWD_OPTIONS, FLOOR_OPTIONS, REPORT_KINDS, SUBMIT_STYLES, VENUE_TYPES } from "../shared/constants";
import { isCivilDate } from "../shared/schedule";
import { parseYouTubeId } from "../shared/youtube";
import { normalizeState } from "../shared/states";

export const CLIENT_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

const emptyToNull = (value: unknown) => (typeof value === "string" && value.trim() === "" ? null : value);

const optionalText = (max: number) =>
  z.preprocess(emptyToNull, z.string().trim().max(max, `Keep this under ${max} characters`).nullable().optional());

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 20:30");
const optionalClock = z.preprocess(emptyToNull, clock.nullable().optional());

const optionalCoord = (min: number, max: number) =>
  z.preprocess(
    (value) => (value === "" || value === undefined ? null : typeof value === "string" ? Number(value) : value),
    z.number().min(min).max(max).nullable().optional(),
  );

const httpUrl = z.preprocess(
  emptyToNull,
  z
    .string()
    .trim()
    .max(400)
    .transform((value) => (/^https?:\/\//i.test(value) ? value : `https://${value}`))
    .refine((value) => {
      try {
        const url = new URL(value);
        return (url.protocol === "http:" || url.protocol === "https:") && url.hostname.includes(".");
      } catch {
        return false;
      }
    }, "Enter a valid website URL")
    .nullable()
    .optional(),
);

export const voteSchema = z
  .object({
    kind: z.enum(["crowd", "floor"]),
    value: z.string(),
  })
  .refine(
    (vote) =>
      vote.kind === "crowd"
        ? (CROWD_OPTIONS as string[]).includes(vote.value)
        : (FLOOR_OPTIONS as string[]).includes(vote.value),
    { message: "Unknown tag value", path: ["value"] },
  );

export const REPORT_FIELDS = ["coverCharge", "parkingNotes", "calendarUrl", "website", "ageLimit", "lessonTime", "other"] as const;

export const reportSchema = z
  .object({
    kind: z.enum(REPORT_KINDS.map((k) => k.value) as [string, ...string[]]),
    details: z.string().trim().min(3, "Tell dancers what changed").max(600),
    field: z.preprocess(emptyToNull, z.enum(REPORT_FIELDS).nullable().optional()),
    effectiveDate: z.preprocess(
      emptyToNull,
      z.string().refine(isCivilDate, "Use a valid date").nullable().optional(),
    ),
    reporterName: optionalText(80),
  })
  .strict();

export const submitSchema = z
  .object({
    name: z.string().trim().min(3, "Add the dance or venue name").max(120),
    organizer: z.string().trim().min(2, "Who runs it?").max(120),
    city: z.string().trim().min(2, "Which city?").max(60),
    state: z
      .preprocess(
        (value) => (value === undefined || value === null || (typeof value === "string" && value.trim() === "") ? "TX" : value),
        z
          .string()
          .trim()
          .refine((value) => normalizeState(value) !== null, "Pick a US state")
          .transform((value) => normalizeState(value) as string),
      ),
    metro: optionalText(60),
    address: z.string().trim().min(5, "Add a street address").max(200),
    lat: optionalCoord(-90, 90),
    lng: optionalCoord(-180, 180),
    venueType: z.enum(VENUE_TYPES.map((t) => t.value) as [string, ...string[]]),
    sizeTier: z.enum(["large", "medium", "small"]),
    frequency: z.enum(["weekly", "monthly", "select_dates"]),
    daysOfWeek: z
      .array(z.number().int().min(0).max(6))
      .min(1, "Pick at least one day")
      .max(7)
      .transform((days) => [...new Set(days)].sort((a, b) => a - b)),
    weekOfMonth: z
      .array(z.number().int().min(1).max(5))
      .max(5)
      .optional()
      .transform((weeks) => (weeks ? [...new Set(weeks)].sort((a, b) => a - b) : weeks)),
    lessonStart: optionalClock,
    lessonEnd: optionalClock,
    socialStart: clock,
    socialEnd: optionalClock,
    styles: z
      .array(z.enum(SUBMIT_STYLES as unknown as [string, ...string[]]))
      .min(1, "Pick at least one style")
      .transform((styles) => [...new Set(styles)]),
    musicType: z.enum(["live_band", "dj", "both"]),
    musicNotes: optionalText(300),
    beginnerLesson: z.boolean(),
    lessonNotes: optionalText(300),
    coverCharge: optionalText(80),
    website: httpUrl,
    youtubeUrl: z.preprocess(
      emptyToNull,
      z
        .string()
        .trim()
        .max(300)
        .refine((value) => parseYouTubeId(value) !== null, "That doesn't look like a YouTube video link")
        .nullable()
        .optional(),
    ),
    description: optionalText(500),
    isCollegeClub: z.boolean().optional(),
    submittedBy: optionalText(80),
  })
  .strict()
  .refine((input) => !(input.lessonEnd && !input.lessonStart), {
    message: "Add a lesson start time",
    path: ["lessonStart"],
  })
  .refine((input) => (input.lat == null) === (input.lng == null), {
    message: "Provide both latitude and longitude, or leave both empty",
    path: ["lat"],
  });

export type SubmitPayload = z.infer<typeof submitSchema>;
export type ReportPayload = z.infer<typeof reportSchema>;

export function formatIssues(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "form";
    out[key] ??= issue.message;
  }
  return out;
}
