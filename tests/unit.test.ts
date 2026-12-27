import { describe, expect, it, vi } from "vitest";
import { llmClassify } from "@/lib/agent/llm";
import { isStop, parseMessage } from "@/lib/agent/nlu";
import { checkReattempt, validDates } from "@/lib/dates";
import { detectLanguage } from "@/lib/language";
import { redact, redactObject } from "@/lib/mask";

const MON = new Date("2026-12-28T04:00:00Z");
const SAT = new Date("2027-01-02T04:00:00Z");

describe("re-attempt dates (IST)", () => {
  it("allows today to 3 days ahead only", () => {
    expect(checkReattempt(MON, "2026-12-31", "morning")).toBeNull();
    expect(checkReattempt(MON, "2027-01-01")).toBe("too_far");
    expect(checkReattempt(MON, "2026-12-27")).toBe("past");
  });
  it("rejects Sundays", () => {
    expect(checkReattempt(SAT, "2027-01-03")).toBe("sunday");
    expect(validDates(SAT)).not.toContain("2027-01-03");
  });
  it("rejects a slot that is already over", () => {
    expect(checkReattempt(new Date("2026-12-28T08:00:00Z"), "2026-12-28", "morning")).toBe("slot_over");
  });
  it("uses the IST day, not the UTC day", () => {
    expect(validDates(new Date("2026-12-28T20:00:00Z"))[0]).toBe("2026-12-29");
  });
});

describe("understanding messages", () => {
  it.each(["STOP", "stop.", "stop bhejna band karo", "please stop texting me", "quit bothering me", "ab koi msg mat karna", "मुझे संदेश मत भेजिए", "எனக்கு இனி மெசேஜ் அனுப்ப வேண்டாம்"])(
    "treats %s as opt-out", (t) => expect(isStop(t)).toBe(true));
  it.each(["You people are useless idiots, stop wasting my time", "Pagal ho kya, baar baar message kyun", "I did not get any message", "don't cancel, come tomorrow"])(
    "does not treat %s as opt-out", (t) => expect(isStop(t)).toBe(false));
  it("does not read a date as a street address", () => {
    const p = parseMessage("I'm out of town, try on the 30th in the evening", MON);
    expect(p.address.line1).toBeUndefined();
    expect(p).toMatchObject({ date: "2026-12-30", slot: "evening" });
  });
  it("does not treat a hedged answer as yes", () => {
    expect(parseMessage("yes but don't book it yet", MON).confirm).not.toBe("yes");
  });
  it("detects the four languages", () => {
    expect(detectLanguage("कल शाम को भेज दीजिए")).toBe("hi");
    expect(detectLanguage("நாளை காலை வாருங்கள்")).toBe("ta");
    expect(detectLanguage("Kal subah bhej do")).toBe("hinglish");
    expect(detectLanguage("Please come tomorrow evening")).toBe("en");
  });
});

describe("privacy", () => {
  it("masks phones, pincodes and names", () => {
    expect(redact("Asha 9876543210 pin 560038", ["Asha Rao"])).not.toMatch(/Asha|98765|560038/);
    expect(JSON.stringify(redactObject({ payload: { line1: "12 MG Road", slot: "evening" } }))).not.toContain("MG Road");
  });
  it("never sends addresses or numbers to the LLM", async () => {
    vi.stubEnv("LLM_PROVIDER", "anthropic");
    vi.stubEnv("LLM_ALLOW_SYNTHETIC_TEXT", "true");
    vi.stubEnv("LLM_API_KEY", "k");
    vi.stubEnv("LLM_MODEL", "m");
    const f = vi.fn(async () => new Response(JSON.stringify({ content: [{ type:'tool_use',name:'classify',input:{intent:'unclear',confidence:0.5,sentiment:'neutral',day_offset:null,slot:null,ambiguous:true,negated:false} }] })));
    await llmClassify("Flat 9, Rose Apartments 400053", [], f as typeof fetch);
    await llmClassify("call 9876543210", [], f as typeof fetch);
    expect(f).not.toHaveBeenCalled();
    await llmClassify("Asha here, what now", ["Asha"], f as typeof fetch,{synthetic:true},async()=>true);
    expect(String((f.mock.calls[0] as unknown[])[1] && JSON.stringify((f.mock.calls[0] as unknown[])[1]))).not.toContain("Asha");
    vi.unstubAllEnvs();
  });
});

describe("calendar and ambiguity regressions",()=>{
  it("rejects invalid calendar dates rather than accepting normalized dates",()=>{
    expect(checkReattempt(MON,"2026-12-32")).toBe("past");
    expect(checkReattempt(MON,"2026-99-99")).toBe("past");
  });
  it("does not treat a negated online payment as a request",()=>{
    expect(parseMessage("I don't want to pay online",MON).prepaid).toBe(false);
  });
});

describe("offline learned intent classifier",()=>{
 it("emits a normalized score and a known model label",async()=>{
   const {learnedIntent}=await import("@/lib/agent/learned");
   const result=learnedIntent("I am not at home please deliver tomorrow evening");
   expect(result).not.toBeNull();
   expect(result!.score).toBeGreaterThan(0);
   expect(result!.score).toBeLessThanOrEqual(1);
   expect(result!.model).toContain("logreg");
 });
 it("returns no prediction for text with no learned features",async()=>{
   const {learnedIntent}=await import("@/lib/agent/learned");
   expect(learnedIntent("🪐🪐🪐")).toBeNull();
 });
});
