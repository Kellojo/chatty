import type { Component } from 'svelte';
import type { OpenUIComponentProps } from '../../context.js';
import IconButton from './icon-button.svelte';
import Pressable from './pressable.svelte';
import TextArea from './text-area.svelte';
import SegmentedControl from './segmented-control.svelte';
import RadioGroup from './radio-group.svelte';
import DatePicker from './date-picker.svelte';
import Form from './form.svelte';
import Timer from './timer.svelte';
import Flashcard from './flashcard.svelte';
import Celebration from './celebration.svelte';

// Each component gets loosely typed props: it reads what the model wrote defensively.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type OpenUIComponent = Component<OpenUIComponentProps<any>>;

/** The Svelte component for each name in `$lib/openui/defs/inputs-play.ts`. */
export const inputsPlayRenderers: Record<string, OpenUIComponent> = {
	IconButton,
	Pressable,
	TextArea,
	SegmentedControl,
	RadioGroup,
	DatePicker,
	Form,
	Timer,
	Flashcard,
	Celebration
};
