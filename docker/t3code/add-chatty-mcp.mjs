// Adds Chatty's MCP gateway to T3 Code's settings, so every agent session gets
// Chatty's MCP servers. The entry names the key as ${CHATTY_API_KEY}, which T3
// Code fills in from the environment when a session starts, so the key itself
// is never written to the file. An existing `chatty` entry is left as it is,
// and so is a file T3 Code couldn't read either.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const file = `${process.env.T3CODE_HOME}/userdata/settings.json`;

let settings = {};
try {
	settings = JSON.parse(await readFile(file, 'utf8'));
} catch (error) {
	if (error.code !== 'ENOENT') {
		console.error(`Not adding Chatty's MCP server: can't read ${file} (${error.message}).`);
		process.exit(0);
	}
}

settings.mcpServers ??= {};
if (settings.mcpServers.chatty) process.exit(0);
settings.mcpServers.chatty = {
	url: '${CHATTY_MCP_URL:-http://chatty:3000/api/mcp}',
	headers: { Authorization: 'Bearer ${CHATTY_API_KEY}' }
};

await mkdir(dirname(file), { recursive: true });
await writeFile(`${file}.tmp`, JSON.stringify(settings, null, 2) + '\n');
await rename(`${file}.tmp`, file);
console.log("Added Chatty's MCP server to T3 Code's settings.");
