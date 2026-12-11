export interface ScreenshotItem {
	file: 'img/home.png' | 'img/search.png';
	title: string;
	caption: string;
	alt: string;
}

export const SCREENSHOTS: ScreenshotItem[] = [
	{
		file: 'img/home.png',
		title: 'Home',
		caption: 'Hero banner, Continue Watching, and poster rows',
		alt: 'Moviebai Home screen with hero banner and poster carousels'
	},
	{
		file: 'img/search.png',
		title: 'Explore',
		caption: 'Search with type, genre, and year filters',
		alt: 'Moviebai Explore screen with search filters'
	}
];

export interface SpecItem {
	term: string;
	detail: string;
}

export const SPECS: SpecItem[] = [
	{
		term: 'Multi-source player',
		detail: 'Adaptive HLS via hls.js, direct MP4, quality switching, and a server switcher with automatic fallback.'
	},
	{
		term: 'Subtitles',
		detail: 'Remote and local .srt / .vtt subtitles, auto-converted to WebVTT.'
	},
	{
		term: 'Watch party',
		detail: 'Host a room, share a 6-character code, and keep play, pause, and seek in sync with chat.'
	},
	{
		term: 'Offline movies',
		detail: 'Download movies with a direct MP4 or WebM source and watch them from the Downloads page.'
	},
	{
		term: 'Pluggable providers',
		detail: 'Stremio addons, Jellyfin, embed URL templates, and custom JSON endpoints, configured in Settings.'
	},
	{
		term: 'Local-first',
		detail: 'Watchlist, progress, and settings stay on your device. No accounts, no telemetry.'
	}
];

export interface ChipItem {
	bold: string;
	rest: string;
	soon?: boolean;
}

export const FEATURE_CHIPS: ChipItem[] = [
	{ bold: 'Continue', rest: 'watching' },
	{ bold: 'Watchlist', rest: 'on-device' },
	{ bold: 'Seasons', rest: '& episodes' },
	{ bold: 'Trailers', rest: '& cast' },
	{ bold: 'Rust', rest: 'CORS proxy' },
	{ bold: 'Built-in', rest: 'ad blocking' },
	{ bold: 'Tauri 2', rest: 'auto-updater' },
	{ bold: 'Watch party', rest: 'chat' }
];

export interface FaqItem {
	question: string;
	answer: string;
	link?: { label: string; href: string };
}

export const REPO_URL = 'https://github.com/Drakaniia/Moviebai';
export const RELEASES_URL = `${REPO_URL}/releases`;
export const LATEST_RELEASE_URL = `${REPO_URL}/releases/latest`;
export const ISSUES_URL = `${REPO_URL}/issues/new`;

export const FAQ_ITEMS: FaqItem[] = [
	{
		question: 'Is Moviebai free and open source?',
		answer: 'Yes. Moviebai is free, open-source software under the MIT licence.',
		link: { label: 'View source on GitHub', href: REPO_URL }
	},
	{
		question: 'Does Moviebai host any videos?',
		answer: 'No. Moviebai is a catalogue and player. Titles come from TMDB, and playback comes from the providers you configure.'
	},
	{
		question: 'Which platforms are supported?',
		answer: 'Android (APK) and Windows, macOS, and Linux desktop builds, published on GitHub Releases.'
	},
	{
		question: 'How does watch party work?',
		answer: 'Open a title with the native player, choose Host party, and share the code. Guests join with the code and follow your playback. Embedded third-party players cannot be synced.'
	},
	{
		question: 'What data does it keep?',
		answer: 'Your watchlist, progress, and settings live in local storage on your device. This website uses no cookies; it reads public release data from the GitHub API.'
	}
];
