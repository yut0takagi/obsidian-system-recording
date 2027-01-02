import { beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import type SystemRecordingPlugin from "./main";

// The obsidian package has only types, so the classes the tab uses are faked.
const rows = vi.hoisted(() => [] as { name: string; desc: string; heading: boolean; click?: () => unknown }[]);

vi.mock("obsidian", () => {
	/** Every control method returns the control itself. */
	const control = (row: (typeof rows)[number]): unknown => {
		const proxy: unknown = new Proxy({ inputEl: {} }, {
			get: (target, key) => {
				if (key === "inputEl") return target.inputEl;
				return (arg: unknown) => {
					if (key === "onClick") row.click = arg as () => unknown;
					return proxy;
				};
			},
		});
		return proxy;
	};
	class Setting {
		row = { name: "", desc: "", heading: false } as (typeof rows)[number];
		constructor() { rows.push(this.row); }
		setName(name: string) { this.row.name = name; return this; }
		setDesc(desc: string) { this.row.desc = desc; return this; }
		setHeading() { this.row.heading = true; return this; }
		private add(build: (c: unknown) => unknown) { build(control(this.row)); return this; }
		addText = (b: (c: unknown) => unknown) => this.add(b);
		addTextArea = (b: (c: unknown) => unknown) => this.add(b);
		addDropdown = (b: (c: unknown) => unknown) => this.add(b);
		addToggle = (b: (c: unknown) => unknown) => this.add(b);
		addButton = (b: (c: unknown) => unknown) => this.add(b);
	}
	class PluginSettingTab {
		containerEl = { empty: () => { rows.length = 0; } };
	}
	return { PluginSettingTab, Setting };
});

import { DEFAULT_SETTINGS, SystemRecordingSettingTab } from "./settings";

function createTab() {
	const authenticateCalendar = vi.fn(() => Promise.resolve());
	const plugin = {
		settings: { ...DEFAULT_SETTINGS },
		credentials: { usesSecretStorage: true, getClientSecret: () => "" },
		isCalendarAuthenticated: () => false,
		registerDomEvent: () => undefined,
		authenticateCalendar,
	} as unknown as SystemRecordingPlugin;
	return { tab: new SystemRecordingSettingTab({} as App, plugin), authenticateCalendar };
}

describe("SystemRecordingSettingTab", () => {
	beforeEach(() => { rows.length = 0; });

	it("gives every row a name and a description for the settings search", () => {
		const items = createTab().tab.getSettingDefinitions()
			.flatMap((item) => ("items" in item ? item.items : [item]));
		expect(items).toHaveLength(10);
		for (const item of items) {
			expect(item.name).not.toBe("");
			expect(item.desc).toBeTruthy();
		}
		expect(new Set(items.map((item) => item.name)).size).toBe(items.length);
	});

	it("draws the same rows in display() for Obsidian older than 1.13.0", () => {
		const { tab } = createTab();
		tab.display();
		const expected = tab.getSettingDefinitions().flatMap((item) =>
			"items" in item ? [item.heading, ...item.items.map((row) => row.name)] : [item.name]
		);
		expect(rows.map((row) => row.name)).toEqual(expected);
		expect(rows.filter((row) => row.heading)).toHaveLength(1);
	});

	it("redraws with update() where it exists, and by itself where it does not", async () => {
		const { tab, authenticateCalendar } = createTab();
		tab.display();
		const drawn = rows.length;
		const click = rows.find((row) => row.name === "Google 認証")?.click;
		rows.length = 0;

		await click?.();
		expect(authenticateCalendar).toHaveBeenCalledTimes(1);
		expect(rows).toHaveLength(drawn);

		const update = vi.fn();
		Object.assign(tab, { update });
		rows.length = 0;
		await click?.();
		expect(update).toHaveBeenCalledTimes(1);
		expect(rows).toHaveLength(0);
	});
});
