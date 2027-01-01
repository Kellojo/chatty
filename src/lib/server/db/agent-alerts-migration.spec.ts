import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import Database from 'better-sqlite3';

it('keeps alerting as the notification switches did before', () => {
	const db = new Database(':memory:');
	db.exec(`
		CREATE TABLE agents (id TEXT, user_id TEXT, coding_target TEXT);
		CREATE TABLE agent_runs (id TEXT);
		CREATE TABLE user_settings (user_id TEXT, key TEXT, value TEXT);
		INSERT INTO agents VALUES ('builtin', NULL, NULL);
		INSERT INTO agents SELECT u || '-chat', u, NULL FROM (SELECT 'default' u UNION SELECT 'on' UNION SELECT 'off' UNION SELECT 'runs');
		INSERT INTO agents SELECT u || '-coding', u, '{}' FROM (SELECT 'default' u UNION SELECT 'on' UNION SELECT 'off' UNION SELECT 'runs');
		INSERT INTO user_settings VALUES
			('on', 'notificationTriggers', '{"agentRuns":true}'),
			('on', 'pushTriggers', '{"replies":false}'),
			('off', 'notificationTriggers', '{"codingFinished":true}'),
			('off', 'pushTriggers', '{"codingFinished":false,"agentRuns":false}'),
			('runs', 'pushTriggers', '{"codingFinished":false,"agentRuns":true}');
	`);
	db.exec(readFileSync('migrations/0109_agent_alerts.sql', 'utf8'));
	const modes = Object.fromEntries(
		db.prepare('SELECT id, alert_mode FROM agents').raw().all() as [string, string][]
	);
	expect(modes).toEqual({
		builtin: 'problems',
		'default-chat': 'problems',
		'default-coding': 'every',
		'on-chat': 'every',
		'on-coding': 'every',
		'off-chat': 'problems',
		'off-coding': 'problems',
		'runs-chat': 'every',
		'runs-coding': 'every'
	});
});
