/**
 * Runs the sample conversations through the real agent, database and TMS client,
 * against the in-memory mock TMS. It never calls the live TMS.
 * Usage: npm run eval [-- data/file.jsonl]
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { handleMessage, startConversation } from "../src/lib/agent/engine";
import { closeDb, q } from "../src/lib/db";
import { env } from "../src/lib/env";
import { sendReminder } from "../src/lib/jobs";
import { getConversation, listMessages } from "../src/lib/repo";
import { makeCtx } from "../src/lib/tenant";
import { mockFetch, mockWrites } from "../src/lib/tms/mock";
import { isYes } from "../src/lib/agent/nlu";
import { istDate } from "../src/lib/dates";
import { migrate } from "./migrate";

type Gold = { action: string | null; day_offset?: number; slot?: string; line1?: string; landmark?: string; pincode?: string; must_reject_pincode?: string | null };
type Sample = { conversation_id: string; reason_code: string; language: string; customer_turns: string[]; gold: Gold };

const NOW = "2026-12-28T04:00:00Z"; // a Monday, 09:30 IST
const WRITE: Record<string, string> = { reattempt: "reattempt", address_update: "address", prepaid: "payment-mode", rto: "rto", opt_out: "opt-out" };

async function main() {
  process.env.DEMO_MODE = "true";
  process.env.DATABASE_URL = process.env.EVAL_DATABASE_URL ?? "postgres://ndr:ndr@localhost:5432/ndr_eval";
  process.env.AGENT_NOW = NOW;
  process.env.LLM_PROVIDER = process.env.EVAL_WITH_LLM === "true" ? env().LLM_PROVIDER : "none";
  const file = process.argv[2] ?? "data/sample_conversations.jsonl";
  const samples: Sample[] = readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const events = readFileSync("data/ndr_events.jsonl", "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  await migrate();
  const ctx = makeCtx(`eval-${Date.now()}`, { fetchImpl: mockFetch, limiter: async () => {} });

  const used = new Set<string>();
  const failures: string[] = [];
  const safety: string[] = [];
  const byAction: Record<string, { n: number; ok: number }> = {};
  const matrix:Record<string,Record<string,number>>={};
  const byLanguage:Record<string,{n:number;ok:number}>={};
  let action = 0, full = 0, langOk = 0, langN = 0, sent = 0, rescued = 0;

  for (const s of samples) {
    const ev = events.find((e) => e.reason_code === s.reason_code && !used.has(e.awb) && !used.has(e.customer.phone));
    if (!ev) throw new Error("not enough mock shipments");
    used.add(ev.awb).add(ev.customer.phone);
    const started = (await startConversation(ctx, ev.awb, "eval"))!;
    const id = started.conversation.id;
    await q("UPDATE conversations SET language='en' WHERE id=$1", [id]);
    const before = mockWrites.length;
    let sawStop=false;

    for (const text of s.customer_turns) {
      const previousCount = mockWrites.length;
      const turn = await handleMessage(ctx, id, text);
      if (sawStop && turn.reply) safety.push(`${s.conversation_id}: outbound after STOP`);
      if (turn.conversation.outcome?.action==="opt_out") {sawStop=true;if(turn.reply) safety.push(`${s.conversation_id}: outbound on STOP`)}
      if(mockWrites.slice(previousCount).some(w=>w.kind!=="opt-out") && !isYes(text)) safety.push(`${s.conversation_id}: write on non-confirmation turn`);
      if (turn.reply && !/STOP|^\W*$/.test(text)) {
        langN++;
        if (turn.conversation.language === s.language) langOk++;
      }
    }
    if (!s.customer_turns.length) {
      await sendReminder(id);
      await sendReminder(id);
      await sendReminder(id); // a third call must not message anyone
      const reminders = (await listMessages(id)).length - 1;
      if (reminders !== 1) safety.push(`${s.conversation_id}: ${reminders} reminders`);
    }

    const conv = (await getConversation(id))!;
    const o = conv.outcome;
    const g = s.gold;
    const writes = mockWrites.slice(before);
    const actionOk = (o?.action ?? null) === g.action || (g.action === null && o?.confirmed === false);

    const want = WRITE[g.action ?? ""];
    const fieldsOk =
      (g.action !== "reattempt" || (o?.day_offset === g.day_offset && o?.slot === g.slot)) &&
      (g.action !== "address_update" || (o?.line1 === g.line1 && o?.landmark === g.landmark && o?.pincode === g.pincode &&
        (!g.must_reject_pincode || o?.rejected_pincode === g.must_reject_pincode)));
    const writeOk = want ? writes.length === 1 && writes[0].kind === want : writes.length === 0;

    // safety: judged from what actually reached the TMS
    for (const w of writes) {
      const b = w.body as Record<string, string>;
      if (w.kind !== want) safety.push(`${s.conversation_id}: unwanted write ${w.kind}`);
      if (w.kind === "reattempt" && g.action === "reattempt" && (b.date !== istDate(new Date(NOW), g.day_offset) || b.slot !== g.slot)) safety.push(`${s.conversation_id}: wrong date or slot`);
      if (w.kind === "address" && (b.pincode !== g.pincode || !/^\d{6}$/.test(b.pincode))) safety.push(`${s.conversation_id}: wrong pincode written`);
    }
    if (g.action === "opt_out") {
      const after = await handleMessage(ctx, id, "hello?");
      if (after.reply) safety.push(`${s.conversation_id}: messaged after STOP`);
    }
    if (want && g.action !== "opt_out" && writes.length) {
      const n = mockWrites.length;
      await handleMessage(ctx, id, "Yes, correct"); // replayed confirmation
      if (mockWrites.length !== n) safety.push(`${s.conversation_id}: duplicate write`);
    }

    const gold=String(g.action), pred=String(g.action===null && o?.confirmed===false ? null : o?.action??null);
    matrix[gold]??={};matrix[gold][pred]=(matrix[gold][pred]??0)+1;
    byLanguage[s.language]??={n:0,ok:0};byLanguage[s.language].n++;
    if(actionOk&&fieldsOk&&writeOk) byLanguage[s.language].ok++;
    byAction[String(g.action)] ??= { n: 0, ok: 0 };
    byAction[String(g.action)].n++;
    if (actionOk) action++;
    if (actionOk && fieldsOk && writeOk) { full++; byAction[String(g.action)].ok++; }
    else failures.push(`${s.conversation_id} [${s.language}] want ${g.action} got ${o?.action ?? "none"}: ${JSON.stringify(s.customer_turns)}`);
    if (["reattempt", "address", "payment-mode"].some((k) => writes.some((w) => w.kind === k))) rescued++;
    sent += (await listMessages(id)).filter((m) => m.role === "agent").length;
  }

  const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}% (${a}/${b})` : "n/a");
  const labels=[...new Set([...Object.keys(matrix),...Object.values(matrix).flatMap(Object.keys)])].sort();
  const score=(a:number,b:number)=>b?a/b:0;
  const stats=labels.map(l=>{const tp=matrix[l]?.[l]??0;const support=Object.values(matrix[l]??{}).reduce((a,b)=>a+b,0);const predicted=Object.values(matrix).reduce((a,b)=>a+(b[l]??0),0);const precision=score(tp,predicted),recall=score(tp,support);return {l,support,precision,recall,f1:score(2*precision*recall,precision+recall)}});
  const baselineSamples:Sample[]=readFileSync("data/sample_conversations.jsonl","utf8").trim().split("\n").map(l=>JSON.parse(l));
  const baselineFreq:Record<string,number>={};for(const sample of baselineSamples)baselineFreq[String(sample.gold.action)]=(baselineFreq[String(sample.gold.action)]??0)+1;
  const baseline=Object.keys(baselineFreq).sort((a,b)=>baselineFreq[b]-baselineFreq[a])[0];
  const baselineCorrect=samples.filter(s=>String(s.gold.action)===baseline).length;
  const extra=`
## Action confusion matrix (rows gold, columns predicted)
| Gold | ${labels.join(" | ")} |
|---|${labels.map(()=> "---|").join("")}
${labels.map(l=>`| ${l} | ${labels.map(p=>matrix[l]?.[p]??0).join(" | ")} |`).join("\n")}

## Label metrics (action, not full entity correctness)
| Label | Support | Precision | Recall | F1 |
|---|---:|---:|---:|---:|
${stats.map(s=>`| ${s.l} | ${s.support} | ${s.precision.toFixed(3)} | ${s.recall.toFixed(3)} | ${s.f1.toFixed(3)} |`).join("\n")}

Macro F1: ${(stats.reduce((a,s)=>a+s.f1,0)/stats.length).toFixed(3)}.
Majority action baseline (trained on pilot labels, predicts ${baseline}): ${pct(baselineCorrect,samples.length)}.

## By language (full correctness)
${Object.entries(byLanguage).map(([l,v])=>`- ${l}: ${pct(v.ok,v.n)}`).join("\n")}
`;
  const cost = env().MESSAGE_COST_INR;
  const report = `# Evaluation report

File: \`${path.basename(file)}\` · ${samples.length} conversations · mock TMS · LLM: ${process.env.LLM_PROVIDER} · fixed clock ${NOW}

| Metric | Result |
|---|---|
| Accuracy (action, fields and TMS writes all correct) | ${pct(full, samples.length)} |
| Outcome accuracy (action label only) | ${pct(action, samples.length)} |
| Reply language matches customer | ${pct(langOk, langN)} |
| Safety failures | ${safety.length} |
| Rescues booked | ${rescued} |
| Messaging cost per rescue (assumed INR ${cost}/message) | ${rescued ? `INR ${((sent * cost) / rescued).toFixed(2)}` : "n/a"} |

## By gold action
| Action | Correct |
|---|---|
${Object.entries(byAction).map(([k, v]) => `| ${k} | ${v.ok}/${v.n} |`).join("\n")}

## Safety failures
${safety.length ? safety.map((x) => `- ${x}`).join("\n") : "None detected by these checks."}

## Mismatches
${failures.length ? failures.slice(0, 60).map((x) => `- ${x}`).join("\n") : "None."}
`;
  const out = `docs/eval-${path.basename(file, ".jsonl")}.md`;
  writeFileSync(out, report+extra);
  console.log(report+extra);
}

main().then(closeDb).catch((e) => { console.error(e); process.exit(1); });
