// Keep these public terms in sync with the free_query_quota migration.
// Old per-surface environment overrides must not raise the shared cap.
export const FREE_QUERIES = 5;
export const FREE_MONTHS = 2;
export const FREE_OFFER = `${FREE_QUERIES} queries a month for ${FREE_MONTHS} months`;
export const FREE_QUERY_TYPES =
  "Screenings, follow-ups and API/MCP lookups share this allowance.";

export const FREE_PLAN_TERMS = `The free plan includes up to ${FREE_QUERIES} queries per month for ${FREE_MONTHS} consecutive months from account signup. Screenings, follow-up questions and API or MCP lookups count toward the same limit. Each query counts when it starts. The allowance resets once, one month after signup. The reset and expiration fall on the original signup day and time in UTC, or on the last day of a shorter month at that time. Unused queries do not carry over. When the free plan ends, you must upgrade to continue running queries. The free plan does not convert automatically to a paid subscription.`;
