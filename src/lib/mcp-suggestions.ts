// MCP servers Chatty suggests under Settings → MCP servers. Nothing connects until someone
// adds one, which creates an ordinary server from its entry here.
//
// An entry belongs here only if it works from Chatty: it lists its tools, lets Chatty register
// for sign-in (oauth) or answers a real request without one (none), and returns its results as
// data rather than only as a widget drawn by another app. Its icon is
// `src/lib/assets/mcp/<id>.webp` (64x64).

export interface McpSuggestion {
	/** Also the name the added server gets, so lowercase letters, digits and dashes. */
	id: string;
	title: string;
	description: string;
	url: string;
	/** 'oauth': everyone signs in with their own account. */
	auth: 'none' | 'oauth';
}

export interface McpSuggestionGroup {
	title: string;
	items: McpSuggestion[];
}

export const MCP_SUGGESTIONS: McpSuggestionGroup[] = [
	{
		title: 'Travel and outdoors',
		items: [
			{
				id: 'kiwi',
				title: 'Kiwi.com',
				description: 'Search flights',
				url: 'https://mcp.kiwi.com/',
				auth: 'none'
			},
			{
				id: 'lastminute',
				title: 'lastminute.com',
				description: 'Search and book flights, hotels and packages',
				url: 'https://mcp.lastminute.com/mcp',
				auth: 'none'
			},
			{
				id: 'slicktrip',
				title: 'SlickTrip',
				description: 'Search flights and hotels, and watch prices',
				url: 'https://mcp.slicktrip.com/mcp',
				auth: 'oauth'
			},
			{
				id: 'letsfg',
				title: 'LetsFG',
				description: 'Search and book flights and hotels',
				url: 'https://letsfg.co/mcp',
				auth: 'oauth'
			},
			{
				id: 'autonomad',
				title: 'Autonomad',
				description: 'Search flights, hotels and tours. A few searches work without an account.',
				url: 'https://mcp.autonomad.ai/mcp',
				auth: 'none'
			},
			{
				id: 'routestack',
				title: 'RouteStack',
				description: 'Search flights and hotels',
				url: 'https://mcp.routestack.ai/mcp',
				auth: 'none'
			},
			{
				id: 'skiplagged',
				title: 'Skiplagged',
				description: 'Search flights and find the cheapest dates',
				url: 'https://mcp.skiplagged.com/mcp',
				auth: 'none'
			},
			{
				id: 'trivago',
				title: 'Trivago',
				description: 'Compare hotel prices',
				url: 'https://mcp.trivago.com/mcp',
				auth: 'none'
			},
			{
				id: 'super',
				title: 'Super.com',
				description: 'Find hotel rates',
				url: 'https://www.super.com/travel/mcp',
				auth: 'none'
			},
			{
				id: 'viator',
				title: 'Viator',
				description: 'Find tours and activities',
				url: 'https://exp-app-mcp.prod.ep.viator.com/mcp',
				auth: 'none'
			},
			{
				id: 'fever',
				title: 'Fever',
				description: 'Find concerts and live events',
				url: 'https://data-search.apigw.feverup.com/mcp',
				auth: 'oauth'
			},
			{
				id: 'tineo',
				title: 'Tineo',
				description: 'Manage your trips and bookings',
				url: 'https://api.tineo.ai/mcp',
				auth: 'oauth'
			},
			{
				id: 'komoot',
				title: 'komoot',
				description: 'Find hiking and cycling routes',
				url: 'https://claude.main.komoot.net/mcp',
				auth: 'none'
			},
			{
				id: 'alltrails',
				title: 'AllTrails',
				description: 'Find hikes',
				url: 'https://www.alltrails.com/mcp',
				auth: 'none'
			},
			{
				id: 'mapbox',
				title: 'Mapbox',
				description: 'Look up places, directions and maps',
				url: 'https://mcp.mapbox.com/mcp',
				auth: 'oauth'
			},
			{
				id: 'xweather',
				title: 'Vaisala Xweather',
				description: 'Current, forecast and past weather',
				url: 'https://mcp.api.xweather.com/mcp',
				auth: 'oauth'
			}
		]
	},
	{
		title: 'Notes, tasks and calendar',
		items: [
			{
				id: 'notion',
				title: 'Notion',
				description: 'Search and edit your workspace',
				url: 'https://mcp.notion.com/mcp',
				auth: 'oauth'
			},
			{
				id: 'evernote',
				title: 'Evernote',
				description: 'Search and edit your notes',
				url: 'https://mcp.evernote.com/mcp',
				auth: 'oauth'
			},
			{
				id: 'twinmind',
				title: 'TwinMind',
				description: 'Search your recorded notes',
				url: 'https://api.twinmind.com/mcp',
				auth: 'oauth'
			},
			{
				id: 'atlassian',
				title: 'Atlassian',
				description: 'Work with Jira and Confluence',
				url: 'https://mcp.atlassian.com/v2/mcp',
				auth: 'oauth'
			},
			{
				id: 'linear',
				title: 'Linear',
				description: 'Manage issues and projects',
				url: 'https://mcp.linear.app/mcp',
				auth: 'oauth'
			},
			{
				id: 'airtable',
				title: 'Airtable',
				description: 'Work with your tables',
				url: 'https://mcp.airtable.com/mcp',
				auth: 'oauth'
			},
			{
				id: 'todoist',
				title: 'Todoist',
				description: 'Manage your tasks',
				url: 'https://ai.todoist.net/mcp',
				auth: 'oauth'
			},
			{
				id: 'trello',
				title: 'Trello',
				description: 'Manage your boards',
				url: 'https://mcp.trello.com/v1',
				auth: 'oauth'
			},
			{
				id: 'calendly',
				title: 'Calendly',
				description: 'Share availability and book meetings',
				url: 'https://mcp.calendly.com/',
				auth: 'oauth'
			}
		]
	},
	{
		title: 'Email and messages',
		items: [
			{
				id: 'microsoft-365',
				title: 'Microsoft 365',
				description: 'Use Outlook, OneDrive, Teams and SharePoint',
				url: 'https://microsoft365.mcp.claude.com/mcp',
				auth: 'oauth'
			},
			{
				id: 'agentmail',
				title: 'AgentMail',
				description: 'Give Chatty its own email inbox',
				url: 'https://mcp.agentmail.to/mcp',
				auth: 'oauth'
			},
			{
				id: 'inkbox',
				title: 'Inkbox',
				description: 'Send email, SMS and WhatsApp from Chatty’s own address',
				url: 'https://inkbox.ai/mcp',
				auth: 'oauth'
			},
			{
				id: 'polly',
				title: 'Polly',
				description: 'Create polls and surveys',
				url: 'https://mcp.polly.ai/',
				auth: 'oauth'
			}
		]
	},
	{
		title: 'Design and documents',
		items: [
			{
				id: 'canva',
				title: 'Canva',
				description: 'Create, edit and export designs',
				url: 'https://mcp.canva.com/mcp',
				auth: 'oauth'
			},
			{
				id: 'miro',
				title: 'Miro',
				description: 'Read and add to boards',
				url: 'https://mcp.miro.com/',
				auth: 'oauth'
			},
			{
				id: 'lucid',
				title: 'Lucid',
				description: 'Create and read diagrams',
				url: 'https://mcp.lucid.app/mcp',
				auth: 'oauth'
			},
			{
				id: 'deepl',
				title: 'DeepL',
				description: 'Translate text and whole documents',
				url: 'https://mcp.deepl.com/v1/mcp',
				auth: 'oauth'
			}
		]
	},
	{
		title: 'Web, research and automation',
		items: [
			{
				id: 'zapier',
				title: 'Zapier',
				description: 'Run actions in thousands of other apps',
				url: 'https://mcp.zapier.com/api/v1/connect',
				auth: 'oauth'
			},
			{
				id: 'apify',
				title: 'Apify',
				description: 'Collect data from websites with ready-made tools',
				url: 'https://mcp.apify.com/',
				auth: 'oauth'
			},
			{
				id: 'firecrawl',
				title: 'Firecrawl',
				description: 'Search websites and extract their data',
				url: 'https://mcp.firecrawl.dev/v2/mcp-search',
				auth: 'oauth'
			},
			{
				id: 'exa',
				title: 'Exa',
				description: 'Search the web and read pages',
				url: 'https://mcp.exa.ai/mcp',
				auth: 'none'
			},
			{
				id: 'tavily',
				title: 'Tavily',
				description: 'Search the web and extract pages',
				url: 'https://mcp.tavily.com/mcp',
				auth: 'oauth'
			},
			{
				id: 'parallel-search',
				title: 'Parallel Search',
				description: 'Search the web and images, and read pages',
				url: 'https://mcp.parallel.ai/mcp',
				auth: 'none'
			},
			{
				id: 'consensus',
				title: 'Consensus',
				description: 'Search scientific papers',
				url: 'https://mcp.consensus.app/mcp',
				auth: 'oauth'
			},
			{
				id: 'tinyfish',
				title: 'TinyFish',
				description: 'Control a browser on real websites',
				url: 'https://agent.tinyfish.ai/mcp',
				auth: 'oauth'
			},
			{
				id: 'anythingmcp',
				title: 'AnythingMCP',
				description: 'Connect business apps such as SAP, DATEV and Etsy',
				url: 'https://cloud.anythingmcp.com/mcp',
				auth: 'oauth'
			},
			{
				id: 'jentic',
				title: 'Jentic',
				description: 'Find and call public APIs',
				url: 'https://api.jentic.com/mcp',
				auth: 'none'
			}
		]
	},
	{
		title: 'Shopping and everyday',
		items: [
			{
				id: 'shop',
				title: 'Shop',
				description: 'Search products across Shopify stores',
				url: 'https://mcp.shop.com/',
				auth: 'none'
			},
			{
				id: 'sonos',
				title: 'Sonos',
				description: 'Control your speakers',
				url: 'https://mcp.ws.sonos.com/mcp',
				auth: 'oauth'
			},
			{
				id: 'malwarebytes',
				title: 'Malwarebytes',
				description: 'Check links, phone numbers and emails for scams',
				url: 'https://scamguard.malwarebytes.com/claude/mcp',
				auth: 'none'
			}
		]
	},
	{
		title: 'Developer',
		items: [
			{
				id: 'context7',
				title: 'Context7',
				description: 'Current documentation for code libraries',
				url: 'https://mcp.context7.com/mcp',
				auth: 'none'
			},
			{
				id: 'microsoft-learn',
				title: 'Microsoft Learn',
				description: 'Search Microsoft documentation',
				url: 'https://learn.microsoft.com/api/mcp',
				auth: 'none'
			}
		]
	}
];

/** Shown before the list is expanded. */
const FEATURED: readonly string[] = [
	'kiwi',
	'notion',
	'microsoft-365',
	'canva',
	'zapier',
	'context7'
];

const ALL = MCP_SUGGESTIONS.flatMap((group) => group.items);

export const FEATURED_MCP_SUGGESTIONS: McpSuggestion[] = ALL.filter((s) => FEATURED.includes(s.id));

export const MCP_SUGGESTION_COUNT = ALL.length;

/** The same address however it was typed: host case, default port and a trailing slash don't count. */
function urlKey(url: string): string {
	if (!URL.canParse(url)) return url;
	const { protocol, host, pathname, search } = new URL(url);
	return `${protocol}//${host}${pathname.replace(/\/+$/, '')}${search}`;
}

const BY_URL = new Map(ALL.map((s) => [urlKey(s.url), s]));

/** The suggestion a server was added from (or matches), by its address. */
export function suggestionForUrl(url: string | null): McpSuggestion | undefined {
	return url ? BY_URL.get(urlKey(url)) : undefined;
}

/** The groups narrowed to what matches a search; empty groups are left out. */
export function searchMcpSuggestions(query: string): McpSuggestionGroup[] {
	const needle = query.trim().toLowerCase();
	if (!needle) return MCP_SUGGESTIONS;
	return MCP_SUGGESTIONS.map((group) => ({
		...group,
		items: group.items.filter((s) =>
			[s.title, s.description, group.title].some((text) => text.toLowerCase().includes(needle))
		)
	})).filter((group) => group.items.length > 0);
}
