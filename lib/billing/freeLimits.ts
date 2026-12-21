// Keep these public terms in sync with the free_query_quota migration.
// Old per-surface environment overrides must not raise the shared cap.
export const FREE_QUERIES = 5;
export const FREE_MONTHS = 5;
export const FREE_OFFER = `${FREE_QUERIES} queries a month for ${FREE_MONTHS} months`;
export const FREE_QUERY_TYPES =
  "Screenings, follow-ups and API/MCP lookups share this allowance.";

export const FREE_PLAN_TERMS = `The free plan includes up to ${FREE_QUERIES} queries per month for ${FREE_MONTHS} consecutive months from account signup. Screenings, follow-up questions and API or MCP lookups count toward the same limit. Each query counts when it starts. The allowance renews at the original signup time in UTC on the same day each month, or on the last day of shorter months. Unused queries do not carry over. After five months, you must upgrade to continue running queries. The free plan does not convert automatically to a paid subscription.`;
