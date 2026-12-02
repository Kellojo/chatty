import { describe, expect, it } from 'vitest';
import { parseTodos } from './todos-payload.js';

describe('todos-payload', () => {
	it('normalizes Apple Reminders style fields', () => {
		const list = parseTodos(
			JSON.stringify({
				reminders: [
					{
						id: 'x1',
						name: 'Pay rent',
						isCompleted: false,
						dueDate: '2026-11-14T09:00:00',
						priority: 1,
						isFlagged: true,
						body: 'Transfer',
						list: { name: 'Home', color: '#FF9500' }
					},
					{ title: 'Water plants', completionDate: '2026-11-08', listName: 'Home' }
				]
			})
		);
		expect(list?.groups).toHaveLength(1);
		expect(list?.groups[0]).toMatchObject({ name: 'Home', color: '#ff9500' });
		expect(list?.groups[0].open[0]).toMatchObject({
			key: 'x1',
			title: 'Pay rent',
			done: false,
			due: { date: '2026-11-14', time: '09:00' },
			priority: 'high',
			flagged: true,
			notes: 'Transfer'
		});
		expect(list?.groups[0].done.map((t) => t.title)).toEqual(['Water plants']);
		expect([list?.open, list?.done]).toEqual([1, 1]);
	});

	it('groups by list and sorts open items by due date, undated last', () => {
		const list = parseTodos(
			JSON.stringify([
				{ title: 'C', list: 'A' },
				{ title: 'B', due: '2026-11-12', list: 'A', priority: 'low' },
				{ title: 'Milk', list: 'Groceries', priority: 5 },
				{ title: 'A', due: '2026-11-10T08:00', list: 'A' },
				'Plain string'
			])
		);
		expect(list?.groups.map((g) => g.name)).toEqual(['A', 'Groceries', null]);
		expect(list?.groups[0].open.map((t) => t.title)).toEqual(['A', 'B', 'C']);
		expect(list?.groups[1].open[0].priority).toBe('medium');
	});

	it('accepts an empty list but rejects broken payloads', () => {
		expect(parseTodos('{"items":[]}')).toMatchObject({ open: 0, done: 0, groups: [] });
		expect(parseTodos('nope')).toBeNull();
		expect(parseTodos('{"items":"x"}')).toBeNull();
		expect(parseTodos('[{"done":true}]')).toBeNull();
	});
});
