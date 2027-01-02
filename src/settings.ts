import { App, DropdownComponent, PluginSettingTab, Setting } from "obsidian";
import type SystemRecordingPlugin from "./main";
import type { StoredTokens } from "./auth/googleOAuth";
import type { OutputFormat } from "./audio/saveRecording";
import { calendarOptions } from "./calendar/calendarOptions";

export interface SystemRecordingSettings {
	recordingFolder: string;
	fileNameTemplate: string;
	outputFormat: OutputFormat;
	googleClientId: string;
	/** Only used when SecretStorage is unavailable (see CredentialStore). */
	googleClientSecret: string;
	/** Only used when SecretStorage is unavailable (see CredentialStore). */
	googleTokens: StoredTokens | null;
	calendarAutoRecord: boolean;
	calendarId: string;
	exclusionKeywords: string;
	openMeetAutomatically: boolean;
}

export const DEFAULT_SETTINGS: SystemRecordingSettings = {
	recordingFolder: "recordings",
	fileNameTemplate: "recording-YYYY-MM-DD-HHmmss-{{title}}",
	outputFormat: "m4a",
	googleClientId: "",
	googleClientSecret: "",
	googleTokens: null,
	calendarAutoRecord: false,
	calendarId: "primary",
	exclusionKeywords: "",
	openMeetAutomatically: false,
};

/**
 * One settings row. It has the shape of Obsidian's SettingDefinitionRender
 * (1.13.0), declared here because the plugin still supports older versions.
 */
interface SettingRow {
	name: string;
	desc?: string;
	render: (setting: Setting) => void;
}

interface SettingRowGroup {
	type: "group";
	heading: string;
	items: SettingRow[];
}

export class SystemRecordingSettingTab extends PluginSettingTab {
    plugin: SystemRecordingPlugin;

    constructor(app: App, plugin: SystemRecordingPlugin) {
        super(app, plugin);
        this.plugin = plugin;
    }

	/**
	 * Obsidian 1.13.0 and later render the tab and index it for the settings
	 * search from this list. Older versions call display(), which uses the same list.
	 */
	getSettingDefinitions(): (SettingRow | SettingRowGroup)[] {
		const authenticated = this.plugin.isCalendarAuthenticated();
		return [
			{
				name: "Recording folder",
				desc: "Folder in your vault to save recordings.",
				render: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder("Recordings")
							.setValue(this.plugin.settings.recordingFolder)
							.onChange(async (value) => {
								this.plugin.settings.recordingFolder = value;
								await this.plugin.saveSettings();
							})
					);
				},
			},
			{
				name: "File name template",
				desc: "Date tokens: YYYY MM DD HH mm ss (also YY MMM MMMM Do ddd dddd hh). {{title}} is the meeting title from the calendar or another plugin. Text in [brackets] is kept as is.",
				render: (setting) => {
					setting.addText((text) =>
						text
							.setValue(this.plugin.settings.fileNameTemplate)
							.onChange(async (value) => {
								this.plugin.settings.fileNameTemplate = value;
								await this.plugin.saveSettings();
							})
					);
				},
			},
			{
				name: "File format",
				desc: "Save as compressed .m4a (about 43 megabytes per hour) or uncompressed .wav (about 635 megabytes per hour). If the .m4a conversion fails, the .wav file is kept.",
				render: (setting) => {
					setting.addDropdown((dropdown) =>
						dropdown
							.addOption("m4a", ".m4a (smaller)")
							.addOption("wav", ".wav (uncompressed)")
							.setValue(this.plugin.settings.outputFormat)
							.onChange(async (value) => {
								this.plugin.settings.outputFormat = value === "wav" ? "wav" : "m4a";
								await this.plugin.saveSettings();
							})
					);
				},
			},
			{
				type: "group",
				heading: "Google カレンダー連携",
				items: [
					{
						name: "クライアント ID",
						desc: "Google で発行したクライアント ID。",
						render: (setting) => {
							setting.addText((text) =>
								text
									.setValue(this.plugin.settings.googleClientId)
									.onChange(async (value) => {
										this.plugin.settings.googleClientId = value.trim();
										await this.plugin.saveSettings();
									})
							);
						},
					},
					{
						name: "クライアントシークレット",
						desc: this.plugin.credentials.usesSecretStorage
							? "Google で発行したクライアントシークレット。Obsidian のシークレットストレージに保存し、data.json には書きません。"
							: "Google で発行したクライアントシークレット。この Obsidian にはシークレットストレージがないため data.json に保存します。",
						render: (setting) => {
							setting.addText((text) => {
								text.inputEl.type = "password";
								text
									.setValue(this.plugin.credentials.getClientSecret())
									.onChange(async (value) => {
										await this.plugin.credentials.setClientSecret(value.trim());
									});
							});
						},
					},
					{
						name: "Google 認証",
						desc: authenticated
							? "認証済み。再認証するとトークンを更新します。"
							: "未認証。クライアント ID とシークレットを設定してから認証してください。",
						render: (setting) => {
							setting.addButton((btn) =>
								btn
									.setButtonText(authenticated ? "再認証" : "認証する")
									.setCta()
									.onClick(async () => {
										await this.plugin.authenticateCalendar();
										this.refresh();
									})
							);
						},
					},
					{
						name: "カレンダー自動録音",
						desc: "予定の開始時刻に録音開始の通知を出します。辞退した予定には出しません。",
						render: (setting) => {
							setting.addToggle((toggle) =>
								toggle
									.setValue(this.plugin.settings.calendarAutoRecord)
									.onChange(async (value) => {
										this.plugin.settings.calendarAutoRecord = value;
										await this.plugin.saveSettings();
										this.plugin.updateScheduler();
									})
							);
						},
					},
					{
						name: "対象カレンダー",
						desc: authenticated
							? "監視するカレンダー。"
							: "監視するカレンダーの ID。既定の primary はメインカレンダー。認証すると一覧から選べます。",
						render: (setting) => this.renderCalendarSetting(setting),
					},
					{
						name: "除外キーワード",
						desc: "タイトルにこれらの語を含む予定は録音しません（改行またはカンマ区切り、大文字小文字無視）。",
						render: (setting) => {
							setting.addTextArea((ta) =>
								ta
									.setValue(this.plugin.settings.exclusionKeywords)
									.onChange(async (value) => {
										this.plugin.settings.exclusionKeywords = value;
										await this.plugin.saveSettings();
									})
							);
						},
					},
					{
						name: "Meet を自動で開く",
						desc: "予定に会議リンクがあれば開始時刻にブラウザで開きます。",
						render: (setting) => {
							setting.addToggle((toggle) =>
								toggle
									.setValue(this.plugin.settings.openMeetAutomatically)
									.onChange(async (value) => {
										this.plugin.settings.openMeetAutomatically = value;
										await this.plugin.saveSettings();
									})
							);
						},
					},
				],
			},
		];
	}

	/** Only called by Obsidian older than 1.13.0. */
	display(): void {
		this.drawRows();
	}

	private drawRows(): void {
		const { containerEl } = this;
		containerEl.empty();
		const addRow = (row: SettingRow) => {
			const setting = new Setting(containerEl).setName(row.name);
			if (row.desc) setting.setDesc(row.desc);
			row.render(setting);
		};
		for (const item of this.getSettingDefinitions()) {
			if ("items" in item) {
				new Setting(containerEl).setName(item.heading).setHeading();
				item.items.forEach(addRow);
			} else {
				addRow(item);
			}
		}
	}

	/** Redraws the tab. update() exists from Obsidian 1.13.0, where display() is not used. */
	private refresh(): void {
		const tab = this as { update?: () => void };
		if (tab.update) tab.update();
		else this.drawRows();
	}

	/** A dropdown of your calendars once authenticated; a plain ID field otherwise. */
	private renderCalendarSetting(setting: Setting): void {
		if (!this.plugin.isCalendarAuthenticated()) {
			setting.addText((text) => {
				text
					.setValue(this.plugin.settings.calendarId)
					.onChange(async (value) => {
						this.plugin.settings.calendarId = value.trim() || "primary";
						await this.plugin.saveSettings();
					});
				// Re-poll immediately once the user finishes editing (avoids per-keystroke API calls).
				this.plugin.registerDomEvent(text.inputEl, "blur", () => {
					this.plugin.refreshCalendarNow();
				});
			});
			return;
		}

		let dropdown: DropdownComponent | null = null;
		const fill = (calendars: Parameters<typeof calendarOptions>[0]) => {
			if (!dropdown) return;
			dropdown.selectEl.empty();
			for (const option of calendarOptions(calendars, this.plugin.settings.calendarId)) {
				dropdown.addOption(option.id, option.label);
			}
			dropdown.setValue(this.plugin.settings.calendarId);
		};
		const load = async () => {
			try {
				fill(await this.plugin.listCalendars());
				setting.setDesc("監視するカレンダー。");
			} catch (e) {
				setting.setDesc(
					`カレンダー一覧を取得できませんでした: ${e instanceof Error ? e.message : String(e)}`
				);
			}
		};

		setting.addDropdown((d) => {
			dropdown = d;
			fill([]);
			d.onChange(async (value) => {
				this.plugin.settings.calendarId = value || "primary";
				await this.plugin.saveSettings();
				this.plugin.refreshCalendarNow();
			});
		});
		setting.addExtraButton((btn) =>
			btn
				.setIcon("refresh-cw")
				.setTooltip("一覧を再読み込み")
				.onClick(() => void load())
		);
		void load();
	}
}
