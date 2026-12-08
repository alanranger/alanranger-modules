-- Cache token columns + request_id for idempotent Anthropic spend logging (Q1610).

alter table api_spend_log
  add column if not exists cache_read_input_tokens integer not null default 0;

alter table api_spend_log
  add column if not exists cache_creation_input_tokens integer not null default 0;

alter table api_spend_log
  add column if not exists request_id text;

create unique index if not exists api_spend_log_request_id_uidx
  on api_spend_log (request_id)
  where request_id is not null;
