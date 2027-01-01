-- When an agent's finished runs alert their owner: 'every' run, when the agent
-- 'decides' it matters, or only for 'problems' (failures and questions).
-- Built-ins stay 'problems'; new user agents default to 'decides' in createAgent.
ALTER TABLE agents ADD COLUMN alert_mode TEXT NOT NULL DEFAULT 'problems';

-- What a run of a 'decides' agent reported (JSON, see RunAlert in agent-alerts.ts).
ALTER TABLE agent_runs ADD COLUMN alert TEXT;

-- Existing agents keep alerting as before. Until now the owner's notification
-- switches decided it: "Agent runs" (off by default) for every agent, and for
-- coding agents also "Coding task finished" (on by default). An agent has one
-- setting for both channels, so where the push and open-tab switches differ,
-- push decides. Push switches never set follow the open tab's.
UPDATE agents SET alert_mode = 'every'
WHERE user_id IS NOT NULL
  AND (
    COALESCE(
      (SELECT json_extract(value, '$.agentRuns') FROM user_settings
       WHERE user_id = agents.user_id AND key = 'pushTriggers'),
      (SELECT json_extract(value, '$.agentRuns') FROM user_settings
       WHERE user_id = agents.user_id AND key = 'notificationTriggers'),
      0
    ) = 1
    OR coding_target IS NOT NULL AND COALESCE(
      (SELECT json_extract(value, '$.codingFinished') FROM user_settings
       WHERE user_id = agents.user_id AND key = 'pushTriggers'),
      (SELECT json_extract(value, '$.codingFinished') FROM user_settings
       WHERE user_id = agents.user_id AND key = 'notificationTriggers'),
      1
    ) = 1
  );
