# Delivery desk walkthrough

Use synthetic reports in the [public desk](https://dellivery-ndr-rescue-six.vercel.app). A completed action persists in the sandbox. Choose a fresh report for a new action and keep secrets and customer details out of screen shares.

## First four minutes · Show a rescue

Open **Explore cases** for the verified Hindi correction, recovered booking and desk takeover. For an interactive example, choose **Open Hindi chat**, review the sample text and send it. Correct the rejected PIN and inspect the confirmation. A TMS outage can leave a confirmed change under review. Show the dispatch history and explain what evidence is missing. Never describe an unverified change as a rescue.

1. Open a future delivery case. Ask for tomorrow morning, then change to evening. Show the actual IST date in the latest proposal. If tomorrow is Sunday, pick a valid date in the chat.
2. Confirm once. Find the dispatch and verified events. Compare the outcome with the [recovered booking](https://dellivery-ndr-rescue-six.vercel.app/#2b585ad3-ef60-40be-8574-96ea462cd42c) where a worker restarted after the TMS committed.
3. Show the Hindi address example in the [README](../README.md). An unserviceable PIN stops the change. The sender sees the corrected address for confirmation. The audit history stays masked.
4. Open the report. Compare fresh and historical imports over the same IST period. Describe the difference between a verified change today and a parcel actually delivered on the next run. Explain how a late reminder still leaves a full response window and how both workers check the same stored state.

## Minutes 4–10 · Trace a customer's confirmation

| Question | Where to look | What to explain |
|---|---|---|
| How does a failure enter the system? | [sync.ts](../server/sync.ts), [maintenance.ts](../server/maintenance.ts) | Poll both ends of the open feed, advance a durable page cursor, and deduplicate by tenant and NDR. A sweep checks current TMS eligibility before posting an opener. |
| How does the judge use a separate key? | [routes.ts](../server/routes.ts), [journal.ts](../server/journal.ts) | Look up the exact AWB. Store an encrypted key bound to the chat and tenant for 24 hours. Resolve later requests through the opaque session handle. |
| What does the AI decide? | [intent.ts](../server/intent.ts), [classify.ts](../server/classify.ts), [scheduling.ts](../server/scheduling.ts) | The small local classifier can suggest asking for a new slot. Rules enforce dates, PIN checks, STOP and exact confirmation. No text goes to an external model. |
| What prevents a wrong reschedule? | [conversations.ts](../server/conversations.ts), [desk.ts](../server/desk.ts) | Changes invalidate prior consent. Lock the contact and shipment, compare versions and persist a confirmed job before dispatch. In takeover mode the assigned operator must apply the customer-confirmed change. |
| What if the response disappears? | [worker.ts](../server/worker.ts), [transport.ts](../server/transport.ts) | The job ID stays the idempotency key. Check the shipment and booking reference before retrying. A matching slot on its own is insufficient. Conflicts go to review. |
| What if the customer says STOP? | [journal.ts](../server/journal.ts), [timers.ts](../server/timers.ts) | Store suppression, invalidate proposals for the contact, enqueue the TMS opt-out, acknowledge once and suppress later messages even during a TMS outage. |

## Minutes 10–14 · Explain a wrong reschedule to the ops head

“Ritu, we booked the wrong slot. I’ll ask dispatch to hold the affected run and have the desk confirm the intended time with the customer. I’ll compare the last confirmed proposal with the booking in the courier system, check for other affected shipments and update you in 30 minutes.”

Use the AWB to locate the selected proposal, confirmation version, actor, dispatch reference and TMS outcome. If the customer never confirmed that version, investigate the consent path. If two bookings exist, compare the operation references. Preserve the timeline and pause the affected automation. Coordinate correction with dispatch because the sandbox has no cancellation endpoint. Verify the correction with ops and add a regression test before resuming.

## Minutes 14–17 · Discuss the trade-offs

- A web chat makes the customer and desk flows testable without phone numbers or a provider account. Channel publication cannot prove a read.
- Polling handles missing webhooks. The shared request budget, scheduler latency and bounded queue can delay outreach. A real rollout needs backlog alerts and independently monitored workers.
- Local language rules and templates keep private data out of model prompts. Unfamiliar phrasing can still fail. A new test caught “I don't want to cancel” being treated as a return request. Now it clears the pending proposal.
- The 300 development cases contain 130 distinct turn sequences. Explain why replay accuracy needs separate validation on unseen messages and how the live sandbox checks differ.
- The synthetic demo uses per-tab operator identities. Add staff authentication, roles and retention controls before using real data. Voice outreach needs a consented channel and a tested opt-out process.

## Minutes 17–20 · Plan week one

Compare pilot brands with similar manual-desk shipments by language, reason and order age. Review daily first contact within 30 minutes, reply rate, handoffs, queue age, resolution median and p90, opt-outs, incorrect changes and duplicate bookings. Pause affected automation immediately for duplicate dispatch, a privacy failure or contact after STOP.

Use distinct shipments in the denominator. For example, ₹90 in channel fees plus ₹30 in infrastructure for 15 provisional rescues is ₹8 per rescue before labor. Add labor separately and revisit any result above ₹10. This example uses assumptions. Actual costs require invoices.

After four weeks compare mature cohorts using returns divided by eligible shipments and successful re-attempts divided by completed re-attempts. Report unresolved cases and sample sizes separately. Pilot targets are RTO below 24% from 31%, re-attempt success above 70% and median resolution below two hours.
