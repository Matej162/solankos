import { cg } from "./cg.ts";

/** Is the key there and which plan does it belong to: /key reports the plan and the monthly credits, never the key. */
const ping = await cg("/ping");
console.log(`/ping → ${ping.status}`);
const key = await cg("/key", {}, "key");
console.log(`/key → ${key.status}`);
if (key.status === 200) {
  const { plan, rate_limit_request_per_minute, monthly_call_credit, current_total_monthly_calls, current_remaining_monthly_calls } = key.body as Record<string, unknown>;
  console.log({ plan, rate_limit_request_per_minute, monthly_call_credit, current_total_monthly_calls, current_remaining_monthly_calls });
} else {
  console.log(typeof key.body === "string" ? key.body.slice(0, 300) : JSON.stringify(key.body).slice(0, 300));
}
