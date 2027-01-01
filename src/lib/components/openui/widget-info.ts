import type { Component } from 'svelte';
import BotIcon from '@lucide/svelte/icons/bot';
import BrainIcon from '@lucide/svelte/icons/brain';
import CalculatorIcon from '@lucide/svelte/icons/calculator';
import CalendarDaysIcon from '@lucide/svelte/icons/calendar-days';
import ChartColumnIcon from '@lucide/svelte/icons/chart-column';
import ClockIcon from '@lucide/svelte/icons/clock';
import CloudSunIcon from '@lucide/svelte/icons/cloud-sun';
import FileIcon from '@lucide/svelte/icons/file';
import MailIcon from '@lucide/svelte/icons/mail';
import LibraryBigIcon from '@lucide/svelte/icons/library-big';
import ListChecksIcon from '@lucide/svelte/icons/list-checks';
import MapPinIcon from '@lucide/svelte/icons/map-pin';
import PlaneIcon from '@lucide/svelte/icons/plane';
import MessagesSquareIcon from '@lucide/svelte/icons/messages-square';
import UtensilsIcon from '@lucide/svelte/icons/utensils';

/** The app's widget components: the icon their card shows and what a person calls them. */
const WIDGETS: Record<string, { icon: Component<{ class?: string }>; label: string }> = {
	Weather: { icon: CloudSunIcon, label: 'weather' },
	Chart: { icon: ChartColumnIcon, label: 'chart' },
	Map: { icon: MapPinIcon, label: 'map' },
	Events: { icon: CalendarDaysIcon, label: 'events' },
	Email: { icon: MailIcon, label: 'email' },
	Flights: { icon: PlaneIcon, label: 'flights' },
	Todos: { icon: ListChecksIcon, label: 'reminders' },
	Mealplan: { icon: UtensilsIcon, label: 'meal plan' },
	Clock: { icon: ClockIcon, label: 'clock' },
	Calc: { icon: CalculatorIcon, label: 'calculation' },
	Memory: { icon: BrainIcon, label: 'memory update' },
	Chats: { icon: MessagesSquareIcon, label: 'chats' },
	Links: { icon: LibraryBigIcon, label: 'sources' },
	File: { icon: FileIcon, label: 'file' },
	Agent: { icon: BotIcon, label: 'agent' }
};

const CALL = new RegExp(String.raw`\b(${Object.keys(WIDGETS).join('|')})\s*\(`);

/**
 * The widget a failed program was about, for its error card: the component an
 * issue names, else the first widget the source calls. Undefined for a
 * program of plain layout parts.
 */
export function failedWidget(
	source: string,
	components: (string | undefined)[]
): { icon: Component<{ class?: string }>; label: string } | undefined {
	const named = components.find((c) => c && Object.hasOwn(WIDGETS, c));
	const name = named ?? CALL.exec(source)?.[1];
	return name ? WIDGETS[name] : undefined;
}
