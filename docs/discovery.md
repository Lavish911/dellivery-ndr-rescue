# Dellivery NDR Rescue | Pilot discovery

**21 December 2026 · Five-day build · Four-week measurement window**

## Where deliveries are lost

About 18% of cash-on-delivery orders fail on the first visit. The courier files a non-delivery report (NDR). Forty people on the Gurugram desk use a spreadsheet to call customers. They reach roughly 35%, sometimes after the parcel is marked for return to origin (RTO). Each return costs a brand ₹150–₹200 in freight. A duplicate booking can penalize a courier.

**Today** · Failed attempt → TMS report → spreadsheet → call queue → manual update or return.

**Pilot** · TMS report → chat in the customer's language → confirmed correction → verified TMS update → next courier run. The desk can take over at any point.

- **Customers** need a short, comprehensible choice, a chance to correct mistakes and a way to stop contact.
- **Fatima and the desk** need the conversation, outstanding action and shipment history in one place. Karan's TMS team needs bounded traffic and one courier instruction per decision.
- **Ritu and pilot brands** need evidence of successful deliveries and cost per rescue. Count each shipment once, even across multiple attempts.

## Five-day boundary

Pilot the five observed failure reasons in browser chat, covering English, Hinglish, Hindi and Tamil. Ask for a valid slot, a serviceable address with house number and landmark, a prepaid switch or an explicit return. The TMS sends payment links. Support one reminder, a staff queue and human takeover. Exclude payments, refunds, discounts, free-delivery promises, route planning, production WhatsApp onboarding and a rollout to all 2,000 brands.

The pack has 2,000 COD cases across ten brands. Its 757 unreachable customers and 462 address issues account for 61% of cases. A preferred language is missing on 613. Offer a language choice there and follow the reply. Confirm the fallback with Fatima.

## How we will judge the pilot

| Measure | Definition and decision |
| --- | --- |
| Outreach | Send within 30 minutes of the failed visit for every eligible new NDR. Separate backlog, opt-outs and replies. Compare reply rate with the desk's 35% reach. |
| Returns | Ritu to confirm the denominator behind the 31% baseline. Target below 24% by week four using the same matured cohort and matched manual controls. |
| Re-attempts | Over 70% delivered among completed re-attempts. Obtain final delivery scans from Karan. A booking alone proves no delivery. |
| Resolution | Median under two hours from failure to confirmed outcome. Track p90 and age of open cases so handoffs cannot hide delays. |
| Cost | Divide cohort spend by distinct verified rescues. Explain results over ₹10. Label booked recoveries as provisional until delivery data arrives. |

## Risks, owners and open decisions

- **Karan** will verify duplicate protection and reconciliation on lost replies. Retry with the same key. Poll to cover dropped events, respect 30 requests per minute per key and alert the desk on backlog.
- **Fatima** will own unanswered cases and incorrect bookings. Proposed timing is one reminder at 30 minutes and handoff at 90. Reconfirm edited slots in IST, today through three days ahead, excluding Sunday.
- **Engineering and legal** will keep identifying details out of model prompts and logs. STOP suppresses contact immediately. Samples expect one receipt. Agree its treatment with legal before real outreach. Close abuse politely without returning the package by inference.

*Evidence · Pilot pack v1.1, client brief, kickoff call, NDR feed and labeled conversations. Targets are prospective.*
