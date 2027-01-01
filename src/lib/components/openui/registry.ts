import type { Component } from 'svelte';
import type { OpenUIComponentProps } from './context.js';
import Col from './components/col.svelte';
import Row from './components/row.svelte';
import Grid from './components/grid.svelte';
import Card from './components/card.svelte';
import Divider from './components/divider.svelte';
import Title from './components/title.svelte';
import Text from './components/text.svelte';
import Caption from './components/caption.svelte';
import Badge from './components/badge.svelte';
import Stat from './components/stat.svelte';
import List from './components/list.svelte';
import ListItem from './components/list-item.svelte';
import Checklist from './components/checklist.svelte';
import Table from './components/table.svelte';
import Link from './components/link.svelte';
import Chart from './components/chart.svelte';
import Button from './components/button.svelte';
import Slider from './components/slider.svelte';
import Select from './components/select.svelte';
import Input from './components/input.svelte';
import Checkbox from './components/checkbox.svelte';
import Weather from './components/weather.svelte';
import Clock from './components/clock.svelte';
import Calc from './components/calc.svelte';
import Memory from './components/memory.svelte';
import Agent from './components/agent.svelte';
import Chats from './components/chats.svelte';
import Links from './components/links.svelte';
import MapView from './components/map.svelte';
import Events from './components/events.svelte';
import Email from './components/email.svelte';
import Flights from './components/flights.svelte';
import Todos from './components/todos.svelte';
import Mealplan from './components/mealplan.svelte';
import File from './components/file.svelte';
import Files from './components/files.svelte';
import { drawingMediaRenderers } from './components/drawing-media/index.js';
import { inputsPlayRenderers } from './components/inputs-play/index.js';
import { layoutTextRenderers } from './components/layout-text/index.js';

// Each component gets loosely typed props: it reads what the model wrote defensively.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type OpenUIComponent = Component<OpenUIComponentProps<any>>;

/**
 * The Svelte component for each name in the shared library
 * (`$lib/openui/library.ts`). A name missing here renders nothing.
 */
export const OPENUI_COMPONENTS: Record<string, OpenUIComponent> = {
	Col,
	Row,
	Grid,
	Card,
	Divider,
	Title,
	Text,
	Caption,
	Badge,
	Stat,
	List,
	ListItem,
	Checklist,
	Table,
	Link,
	Chart,
	Button,
	Slider,
	Select,
	Input,
	Checkbox,
	Weather,
	Clock,
	Calc,
	Memory,
	Agent,
	Chats,
	Links,
	Map: MapView,
	Events,
	Email,
	Flights,
	Todos,
	Mealplan,
	File,
	// Not in the library: made by the renderer from Files that follow each other.
	Files,
	...layoutTextRenderers,
	...inputsPlayRenderers,
	...drawingMediaRenderers
};
