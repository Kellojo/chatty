/**
 * Arrow-key handling for a radiogroup of `[role=radio][data-value]` buttons:
 * arrows (and Home/End) move focus and check the option, wrapping around, as
 * native radio buttons do.
 */
export function radioKeys(select: (value: string) => void, disabled: boolean) {
	return (event: KeyboardEvent) => {
		if (disabled) return;
		const group = event.currentTarget as HTMLElement;
		const radios = [...group.querySelectorAll<HTMLElement>('[role=radio][data-value]')];
		const current = radios.indexOf(event.target as HTMLElement);
		if (current < 0 || radios.length === 0) return;
		const rtl = getComputedStyle(group).direction === 'rtl';
		let next: number;
		switch (event.key) {
			case 'ArrowDown':
				next = current + 1;
				break;
			case 'ArrowUp':
				next = current - 1;
				break;
			case 'ArrowRight':
				next = rtl ? current - 1 : current + 1;
				break;
			case 'ArrowLeft':
				next = rtl ? current + 1 : current - 1;
				break;
			case 'Home':
				next = 0;
				break;
			case 'End':
				next = radios.length - 1;
				break;
			default:
				return;
		}
		event.preventDefault();
		const radio = radios[(next + radios.length) % radios.length];
		radio.focus();
		select(radio.dataset.value!);
	};
}
