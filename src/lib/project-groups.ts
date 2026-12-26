import { NO_PROJECT_TITLE } from './coding-environments.js';
import type { Conversation } from './types.js';

/** Rows of one code project, or a single row that stands on its own (`project` null). */
export type ProjectGroup<T> = { project: string | null; items: T[] };

/**
 * Puts coding tasks of the same project together, at the place of the project's
 * first row. A project with a single task isn't a group, and neither are chats and
 * tasks without a project. Projects go by name, as the sidebar shows them, so
 * checkouts of one project on several machines are together.
 */
export function groupByProject<T extends Pick<Conversation, 'coding'>>(
	items: T[]
): ProjectGroup<T>[] {
	const projectOf = (c: T) => {
		const title = c.coding?.projectTitle;
		return title && title !== NO_PROJECT_TITLE ? title : null;
	};
	const byProject = Map.groupBy(items, projectOf);
	const groups: ProjectGroup<T>[] = [];
	for (const c of items) {
		const project = projectOf(c);
		const members = project === null ? [c] : byProject.get(project)!;
		if (members.length === 1) groups.push({ project: null, items: [c] });
		else if (members[0] === c) groups.push({ project, items: members });
	}
	return groups;
}

/** A task's title without the project's name in front, for where the project is already said. */
export function titleInProject(title: string, project: string): string {
	if (!title.toLowerCase().startsWith(project.toLowerCase())) return title;
	const rest = title.slice(project.length);
	// Only a whole word is the project's name: "Slopquests" isn't "Slopquest".
	const short = /^[\s:–—-]+(.+)$/.exec(rest)?.[1];
	return short ? short[0].toUpperCase() + short.slice(1) : title;
}
