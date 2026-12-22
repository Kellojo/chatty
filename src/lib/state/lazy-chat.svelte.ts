// A chat's messages and its connection to the server, without the AI SDK up front.
//
// Showing a chat only needs the messages. The SDK (with zod, one of the largest parts
// of the chat page) is needed once something is sent or streamed, so it loads then, or
// earlier while the page is idle (`load`).
import type {
	AbstractChat,
	ChatInit,
	ChatState,
	ChatStatus,
	HttpChatTransportInitOptions
} from 'ai';
import type { UIMessage } from '$lib/types.js';

/** Same behavior as `@ai-sdk/svelte`'s state; the SDK reads and writes it once loaded. */
class SvelteChatState implements ChatState<UIMessage> {
	messages: UIMessage[];
	status = $state<ChatStatus>('ready');
	error = $state<Error | undefined>(undefined);

	constructor(messages: UIMessage[]) {
		this.messages = $state(messages);
	}
	pushMessage = (message: UIMessage) => {
		this.messages.push(message);
	};
	popMessage = () => {
		this.messages.pop();
	};
	replaceMessage = (index: number, message: UIMessage) => {
		this.messages[index] = message;
	};
	snapshot = <T>(thing: T): T => $state.snapshot(thing) as T;
}

type Sdk = AbstractChat<UIMessage>;
interface Options {
	id: string;
	messages: UIMessage[];
	transport: HttpChatTransportInitOptions<UIMessage>;
	onError: ChatInit<UIMessage>['onError'];
}

export class LazyChat {
	readonly id: string;
	#options: Options;
	#state: SvelteChatState;
	#sdk: Sdk | null = null;
	#loading: Promise<Sdk> | null = null;
	/** Counts stops, so a request still waiting for the SDK doesn't start after one. */
	#stops = 0;

	constructor(options: Options) {
		this.id = options.id;
		this.#options = options;
		this.#state = new SvelteChatState(options.messages);
	}

	get messages(): UIMessage[] {
		return this.#state.messages;
	}
	set messages(messages: UIMessage[]) {
		this.#state.messages = messages;
	}
	get status(): ChatStatus {
		return this.#state.status;
	}
	get error(): Error | undefined {
		return this.#state.error;
	}

	/** Loads the SDK (once). Rejects when it can't, e.g. offline; the next call tries again. */
	async load(): Promise<void> {
		await this.#load();
	}

	#load(): Promise<Sdk> {
		this.#loading ??= import('ai').then(
			({ AbstractChat, DefaultChatTransport }) => {
				class SvelteChat extends AbstractChat<UIMessage> {}
				const { id, transport, onError } = this.#options;
				return (this.#sdk = new SvelteChat({
					id,
					transport: new DefaultChatTransport(transport),
					onError,
					state: this.#state
				}));
			},
			(e) => {
				this.#loading = null;
				throw e;
			}
		);
		return this.#loading;
	}

	/** Runs `request` on the SDK, unless the chat was stopped while it was loading. */
	async #run(request: (sdk: Sdk) => Promise<void>): Promise<void> {
		if (this.#sdk) return request(this.#sdk);
		const stops = this.#stops;
		const sdk = await this.#load();
		if (stops === this.#stops) await request(sdk);
	}

	sendMessage = (...args: Parameters<Sdk['sendMessage']>) =>
		this.#run((sdk) => sdk.sendMessage(...args));
	regenerate = (...args: Parameters<Sdk['regenerate']>) =>
		this.#run((sdk) => sdk.regenerate(...args));
	resumeStream = (...args: Parameters<Sdk['resumeStream']>) =>
		this.#run((sdk) => sdk.resumeStream(...args));

	async stop(): Promise<void> {
		this.#stops++;
		await this.#sdk?.stop();
	}
}
