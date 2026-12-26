import { describe, expect, it } from 'vitest';
import { NO_PROJECT_TITLE, type CodingConversationSummary } from './coding-environments.js';
import { groupByProject, titleInProject } from './project-groups.js';

const task = (id: string, projectTitle: string | null) => ({
	id,
	coding: projectTitle === null ? null : ({ projectTitle } as CodingConversationSummary)
});
const grouped = (items: ReturnType<typeof task>[]) =>
	groupByProject(items).map((g) => [g.project, ...g.items.map((c) => c.id)]);

describe('groupByProject', () => {
	it('gathers a project at its first row and leaves single tasks alone', () => {
		expect(
			grouped([task('a', 'game'), task('b', 'site'), task('c', 'game'), task('d', 'store')])
		).toEqual([
			['game', 'a', 'c'],
			[null, 'b'],
			[null, 'd']
		]);
	});

	it('never groups chats or tasks without a project', () => {
		expect(
			grouped([
				task('a', null),
				task('b', NO_PROJECT_TITLE),
				task('c', null),
				task('d', NO_PROJECT_TITLE),
				task('e', ''),
				task('f', '')
			])
		).toEqual(['a', 'b', 'c', 'd', 'e', 'f'].map((id) => [null, id]));
	});
});

describe('titleInProject', () => {
	it("drops the project's name from the front of a title", () => {
		expect(titleInProject('Slopquest quick notes', 'Slopquest')).toBe('Quick notes');
		expect(titleInProject('slopquest: netcode', 'Slopquest')).toBe('Netcode');
	});

	it('keeps titles that would lose their meaning', () => {
		expect(titleInProject('Slopquest', 'Slopquest')).toBe('Slopquest');
		expect(titleInProject('Slopquests ranked', 'Slopquest')).toBe('Slopquests ranked');
		expect(titleInProject('Trailer for Slopquest', 'Slopquest')).toBe('Trailer for Slopquest');
	});
});
