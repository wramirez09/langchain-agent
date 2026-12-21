// lib/usage.ts
import { getStripe } from "@/lib/stripe";
import Stripe from "stripe";
import { withRetry, RETRY_CONFIGS } from "./retry";
import { errorTracker, trackRetryError } from "./error-tracking";
import { insertUsageLog } from "./db/repositories/usage.repo";
import { getActiveSubscription } from "./billing/entitlement";

export async function reportUsage({
    userId,
    orgId,
    apiKeyId,
    source = "web",
    quantity = 1,
    usageType,
    environment = "live",
    metadata,
}: {
    userId: string;
    // Attribution only — recorded on the usage_logs row so /usage can roll up
    // per org. It deliberately does NOT select the billing subject: usage is
    // always billed to `userId`'s own subscription (see below).
    orgId?: string;
    apiKeyId?: string;
    source?: "web" | "mobile" | "api";
    quantity?: number;
    usageType: string;
    // Environment of the API key that made the call. Attribution only — `test`
    // keys are served exactly like live ones (same data, same models, same rate
    // limits) and bill exactly like them too: a test request still burns LLM
    // and database spend, so it still meters. Defaults to "live" for
    // first-party web/mobile traffic.
    environment?: "live" | "test";
    // Extra tags for the usage_logs row (e.g. the conversation/follow-up tags
    // the free-plan screening count reads). Never affects Stripe metering.
    metadata?: Record<string, unknown>;
    }): Promise<Stripe.Billing.MeterEvent | null | undefined> {
    const stripe = getStripe();

    // Bill the same person, through the same query, that entitlement uses:
    // metered <=> on the paid plan. `getActiveSubscription` returns only an
    // active/trialing/past_due row, so free, comp and canceled users are logged
    // below but never metered. Previously a canceled user's usage still posted
    // meter events to a dead subscription (and was marked stripe_reported), and
    // a resubscribed user's two rows made the lookup error and go unbilled.
    const subscription = await getActiveSubscription(userId);

    // Attempt Stripe metering when the user has an active metered subscription.
    // This is decoupled from the usage_logs record below: usage is ALWAYS logged
    // regardless of whether (or if) Stripe is billed, so usage_logs reflects real
    // usage — for the /usage rollups, analytics, and quotas — not only billed events.
    let meterEvent: Stripe.Billing.MeterEvent | null = null;

    // Misconfiguration here is silent revenue loss: a billable request is served,
    // logged, and never invoiced. Fail loudly rather than posting an event Stripe
    // will reject — `event_name` was previously a bare `!` assertion, so an unset
    // var meant one rejected API call per request with nothing naming the cause.
    const meterEventName = process.env.STRIPE_METER_EVENT_NAME;

    if (subscription?.metered_item_id) {
        if (!stripe || !meterEventName) {
            const cause = !stripe
                ? "Stripe is not initialized"
                : "STRIPE_METER_EVENT_NAME is not set";
            const errorInfo = errorTracker.trackError(
                new Error(cause),
                "Stripe billing configuration",
                undefined,
                userId,
                undefined,
                "reportUsage-stripe-config"
            );
            console.error(`❌ ${cause} — usage logged but NOT BILLED:`, errorInfo);
        } else {
            // Generate once outside withRetry so all retry attempts share the same key,
            // preventing Stripe from processing duplicate meter events on timeout retries.
            const idempotencyKey = `usage-${userId}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
            try {
                const meterResult = await withRetry(
                    async () =>
                        stripe.billing.meterEvents.create(
                            {
                                event_name: meterEventName,
                                payload: {
                                    stripe_customer_id: subscription.stripe_customer_id,
                                    subscription_id: subscription.stripe_subscription_id,
                                    subscription_item_id: subscription.metered_item_id!,
                                    value: quantity.toString(), // MUST be string
                                },
                            },
                            { idempotencyKey },
                        ),
                    {
                        ...RETRY_CONFIGS.EXTERNAL_API,
                        context: `Stripe billing for user ${userId}`,
                        onRetry: (attempt, error) => {
                            console.warn(`⚠️ [Stripe Billing] Retry ${attempt} for user ${userId}:`, error.message);
                        },
                    },
                );

                if (meterResult.success && meterResult.data) {
                    meterEvent = meterResult.data;
                    console.log("✅ Meter event sent:", meterEvent.identifier);
                } else {
                    throw meterResult.error || new Error("Failed to create meter event");
                }
            } catch (err) {
                // Billing failed — track it, but still record usage below.
                const errorInfo = trackRetryError(
                    err as Error,
                    "Stripe meter event creation",
                    3,
                    userId,
                    "reportUsage-meter-event"
                );
                console.error("❌ Meter event failed after retries (usage still logged):", errorInfo);
            }
        }
    } else if (subscription) {
        console.warn("No metered item → usage logged but not billed");
    }

    // Always record usage (best-effort) — the source of truth for usage.
    try {
        await withRetry(
            async () => {
                await insertUsageLog({
                    user_id: userId,
                    org_id: orgId ?? null,
                    api_key_id: apiKeyId ?? null,
                    source,
                    usage_type: usageType,
                    quantity,
                    stripe_reported: meterEvent !== null,
                    stripe_usage_id: meterEvent?.identifier ?? null,
                    metered_item_id: subscription?.metered_item_id ?? null,
                    // Tagged on every row so rollups can separate test traffic
                    // from live traffic. Both are metered — this is reporting
                    // attribution, not a billing switch.
                    metadata: { environment, ...metadata },
                });
            },
            RETRY_CONFIGS.DATABASE,
        );
    } catch (logError) {
        console.warn("⚠️ Failed to log usage to database (non-critical):", logError);
    }

    return meterEvent;
}

