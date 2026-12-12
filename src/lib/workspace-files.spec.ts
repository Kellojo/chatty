import { describe, expect, it } from 'vitest';
import { workspaceFilePath, workspaceFileUrl } from './workspace-files.js';

describe('workspaceFilePath', () => {
	it('accepts paths inside the workspace', () => {
		expect(workspaceFilePath('photo.jpg')).toBe('photo.jpg');
		expect(workspaceFilePath(' ./out/chart.png ')).toBe('out/chart.png');
		expect(workspaceFilePath('out\\chart.png')).toBe('out/chart.png');
	});

	it('refuses URLs, absolute paths and paths that leave the workspace', () => {
		for (const v of [
			'https://example.com/a.png',
			'data:image/png;base64,AA',
			'//evil.example/a.png',
			'/etc/passwd',
			'C:\\Users\\me\\a.png',
			'C:/a.png',
			'~/a.png',
			'#top',
			'?q=1',
			'../a.png',
			'out/../../a.png',
			'a\0.png',
			'',
			42
		]) {
			expect(workspaceFilePath(v), String(v)).toBeNull();
		}
	});
});

describe('workspaceFileUrl', () => {
	it('encodes each path segment and the conversation id', () => {
		expect(workspaceFileUrl('a/b', 'out/my photo#1.png')).toBe(
			'/api/chat/a%2Fb/workspace-files/out/my%20photo%231.png'
		);
	});
});
