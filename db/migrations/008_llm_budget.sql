-- Shared UTC daily provider request cap across all app instances/tenants.
CREATE TABLE llm_usage_budget (
  day date PRIMARY KEY,
  requests integer NOT NULL CHECK (requests >= 0)
);
