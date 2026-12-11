<script lang="ts">
	import { onMount } from 'svelte';
	import { asset } from '$app/paths';
	import { Download } from '@lucide/svelte';
	import {
		FAQ_ITEMS,
		FEATURE_CHIPS,
		ISSUES_URL,
		LATEST_RELEASE_URL,
		RELEASES_URL,
		REPO_URL,
		SCREENSHOTS,
		SPECS
	} from '#lib/data/site';
	import {
		extractNotes,
		fetchLatestReleases,
		fetchRepoStars,
		findApkAsset,
		findDesktopAssets,
		formatMb,
		timeAgo,
		type DesktopAssets,
		type GitHubRelease
	} from '#lib/github';

	let latestRelease = $state<GitHubRelease | null>(null);
	let releaseCount = $state(0);
	let releaseError = $state(false);
	let stars = $state<number | null>(null);

	const apkAsset = $derived(latestRelease ? findApkAsset(latestRelease) : undefined);
	const latestApkUrl = $derived(apkAsset?.browser_download_url ?? LATEST_RELEASE_URL);
	const desktopAssets: DesktopAssets = $derived(latestRelease ? findDesktopAssets(latestRelease) : {});
	const releaseNotes = $derived(latestRelease ? extractNotes(latestRelease) : []);
	const apkDownloads = $derived(
		latestRelease
			? (latestRelease.assets ?? [])
					.filter((a) => /\.apk$/i.test(a.name))
					.reduce((sum, a) => sum + (a.download_count ?? 0), 0)
			: 0
	);

	function formatDate(iso: string): string {
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) return '';
		const formatted = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
		const relative = timeAgo(iso);
		return relative ? `${formatted} · ${relative}` : formatted;
	}

	onMount(() => {
		fetchLatestReleases()
			.then((list) => {
				releaseCount = list.length;
				if (list.length > 0) latestRelease = list[0];
			})
			.catch(() => {
				releaseError = true;
			});

		fetchRepoStars()
			.then((count) => {
				stars = count;
			})
			.catch(() => {});
	});

	const jsonLd = JSON.stringify({
		'@context': 'https://schema.org',
		'@type': 'SoftwareApplication',
		name: 'Moviebai',
		description:
			'A cross-platform movie and TV app with a multi-source player, watch parties, and offline movies, built with Tauri 2, Svelte 5, and Rust.',
		applicationCategory: 'MultimediaApplication',
		operatingSystem: 'Android, Windows, macOS, Linux',
		isAccessibleForFree: true,
		license: `${REPO_URL}/blob/main/LICENSE`,
		downloadUrl: LATEST_RELEASE_URL,
		sameAs: [REPO_URL],
		offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }
	});
</script>

<svelte:head>
	<title>Moviebai — Movies and TV, everywhere</title>
	<meta
		name="description"
		content="Moviebai is a free, open-source movie and TV app built with Tauri 2, Svelte 5, and Rust. Multi-source player, watch parties, offline movies, zero telemetry."
	/>
	<meta property="og:type" content="website" />
	<meta property="og:title" content="Moviebai — Every story. One app." />
	<meta
		property="og:description"
		content="A cross-platform movie and TV app with a multi-source player, watch parties, and zero telemetry."
	/>
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content="Moviebai — Movies and TV, everywhere" />
	<meta
		name="twitter:description"
		content="No account required. Built with Tauri 2, Svelte 5, and Rust."
	/>
	{@html `<script type="application/ld+json">${jsonLd}</script>`}
</svelte:head>

<main id="main">
	<section
		class="hero"
		id="hero"
		style="--c1: #5b7cff; --c2: #3b2a8f; --c3: #0b0d24;"
	>
		<div class="hero-light" aria-hidden="true"></div>
		<div class="wrap hero-in">
			<div class="hero-copy">
				<a class="release-chip" href="#whats-new">
					<b>{latestRelease ? latestRelease.tag_name : 'New'}</b>
					<span>{releaseNotes[0] ?? 'Free and open source, built with Tauri 2 & Rust'}</span>
				</a>
				<h1>Every story.<br /><em>One app.</em></h1>
				<p class="lede">
					Moviebai is a movie and TV app with a multi-source player, subtitles, watch parties,
					and offline movies. No account, no subscription.
				</p>
				<div class="btn-row">
					<a class="btn btn-primary" href={latestApkUrl}>
						<Download size={18} strokeWidth={2.1} aria-hidden="true" />
						Download for Android
						{#if apkAsset?.size}
							<span class="sub">{formatMb(apkAsset.size)}</span>
						{/if}
					</a>
					<a class="btn" href={REPO_URL}>
						<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
							<path d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.34-3.37-1.34-.45-1.16-1.1-1.46-1.1-1.46-.91-.62.07-.61.07-.61 1 .07 1.53 1.03 1.53 1.03.9 1.52 2.34 1.08 2.91.83.09-.65.35-1.08.63-1.33-2.22-.25-4.55-1.11-4.55-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.02a9.6 9.6 0 0 1 5 0c1.91-1.29 2.75-1.02 2.75-1.02.55 1.38.2 2.4.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.69-4.57 4.93.36.31.68.92.68 1.86v2.75c0 .27.18.58.69.48A10 10 0 0 0 12 2Z" />
						</svg>
						Source on GitHub
					</a>
				</div>
				<p class="hero-meta">
					Android APK · Windows · macOS · Linux · MIT · Private by default
				</p>
			</div>

			<div class="screen" style="max-width: 340px; justify-self: center;">
				<img src={asset('img/home.png')} width="641" height="1389" alt="Moviebai Home screen" />
			</div>
		</div>
	</section>

	<div class="platforms" aria-label="Where Moviebai runs">
		<ul class="wrap">
			<li><b>Android</b> APK</li>
			<li><b>Windows</b> · <b>macOS</b> · <b>Linux</b> installers</li>
			<li><b>Rust</b> core + <b>Svelte 5</b> UI</li>
			<li><b>Watch party</b> with chat</li>
		</ul>
	</div>

	<section class="section" id="screens" aria-labelledby="screens-title">
		<div class="wrap">
			<div class="section-head reveal">
				<h2 id="screens-title">Made for movie night.</h2>
				<p>
					A dark cinema UI with poster rows, filters, and a player that switches servers for you.
				</p>
			</div>
		</div>
		<div class="looks" role="region" aria-label="App screenshots">
			{#each SCREENSHOTS as screen (screen.file)}
				<figure>
					<div class="screen">
						<img src={asset(screen.file)} width="641" height="1389" loading="lazy" alt={screen.alt} />
					</div>
					<figcaption>
						<b>{screen.title}</b>
						{screen.caption}
					</figcaption>
				</figure>
			{/each}
		</div>
	</section>

	<section class="section" id="sound" aria-labelledby="sound-title">
		<div class="wrap">
			<div class="sound">
				<div class="reveal">
					<h2 id="sound-title">Every source, one player.</h2>
					<p>
						HLS, MP4, and embeds in one player, with a Rust proxy that forwards headers and avoids
						WebView CORS limits.
					</p>
				</div>
				<dl class="specs reveal">
					{#each SPECS as spec (spec.term)}
						<div>
							<dt>{spec.term}</dt>
							<dd>{spec.detail}</dd>
						</div>
					{/each}
				</dl>
			</div>
			<ul class="chips" aria-label="Features">
				{#each FEATURE_CHIPS as chip (chip.bold)}
					<li class:soon={chip.soon}>
						<b>{chip.bold}</b> {chip.rest}
					</li>
				{/each}
			</ul>
		</div>
	</section>

	<section class="section" id="download" aria-labelledby="download-title">
		<div class="wrap get">
			<div class="card android reveal">
				<h2 id="download-title">Get Moviebai for Android.</h2>
				<p class="version">
					{#if latestRelease}
						{latestRelease.tag_name}{timeAgo(latestRelease.published_at)
							? `, released ${timeAgo(latestRelease.published_at)}`
							: ''}{apkAsset?.size ? ` · APK, ${formatMb(apkAsset.size)}` : ''}.
					{:else}
						The latest release, straight from GitHub.
					{/if}
				</p>
				<div class="btn-row">
					<a class="btn btn-primary" href={latestApkUrl}>
						<Download size={18} strokeWidth={2.1} aria-hidden="true" />
						Download the APK
					</a>
					<a class="btn" href={RELEASES_URL}>All releases</a>
				</div>
				<ol class="steps">
					<li>
						<b>Download the APK</b>
						<span>Grab the latest Android build directly from GitHub Releases.</span>
					</li>
					<li>
						<b>Allow the install</b>
						<span>Open the APK. If Android asks, allow installs from your browser or file manager.</span>
					</li>
					<li>
						<b>Press play</b>
						<span>Open a title and press play. Add providers or a TMDB key under Settings.</span>
					</li>
				</ol>
				<p class="small-print">
					Android may ask you to allow installs from unknown sources. Desktop builds include the Tauri auto-updater.
				</p>
			</div>

			<ul class="elsewhere reveal">
				<li>
					<h3>Windows, macOS and Linux</h3>
					<p>Desktop installers built in CI via Tauri, with built-in auto-updater support.</p>
					<div class="btn-row">
						<a
							class="btn btn-sm"
							href={desktopAssets.windows?.browser_download_url ?? latestRelease?.html_url ?? LATEST_RELEASE_URL}
						>
							Windows
							{#if desktopAssets.windows?.size}
								<span class="sub">{formatMb(desktopAssets.windows.size)}</span>
							{/if}
						</a>
						<a
							class="btn btn-sm"
							href={desktopAssets.mac?.browser_download_url ?? latestRelease?.html_url ?? LATEST_RELEASE_URL}
						>
							macOS
							{#if desktopAssets.mac?.size}
								<span class="sub">{formatMb(desktopAssets.mac.size)}</span>
							{/if}
						</a>
						<a
							class="btn btn-sm"
							href={desktopAssets.linux?.browser_download_url ?? latestRelease?.html_url ?? LATEST_RELEASE_URL}
						>
							Linux
							{#if desktopAssets.linux?.size}
								<span class="sub">{formatMb(desktopAssets.linux.size)}</span>
							{/if}
						</a>
					</div>
				</li>
			</ul>
		</div>
	</section>

	<section class="section" id="whats-new" aria-labelledby="new-title">
		<div class="wrap duo">
			<div class="card reveal">
				<h2 id="new-title">What's new</h2>
				<p class="intro">
					{#if latestRelease}
						The newest of {releaseCount} published {releaseCount === 1 ? 'build' : 'builds'}, straight from GitHub Releases.
					{:else}
						The latest build, straight from GitHub Releases.
					{/if}
				</p>
				<div class="releases" aria-live="polite">
					{#if latestRelease}
						<article class="rel">
							<div class="ver">
								<b>{latestRelease.tag_name}<span class="new">Latest</span></b>
								{#if formatDate(latestRelease.published_at)}
									<small>{formatDate(latestRelease.published_at)}</small>
								{/if}
							</div>
							<div class="notes">
								<h3>{latestRelease.name || latestRelease.tag_name}</h3>
								{#if releaseNotes.length > 0}
									<ul>
										{#each releaseNotes as note}
											<li>{note}</li>
										{/each}
									</ul>
								{:else}
									<p class="muted">Read the full release notes on GitHub.</p>
								{/if}
							</div>
							<div class="side">
								{#if apkAsset}
									<a class="btn" href={apkAsset.browser_download_url}>
										APK
										{#if apkAsset.size}
											<span class="sub">{formatMb(apkAsset.size)}</span>
										{/if}
									</a>
								{/if}
								<a href={latestRelease.html_url}>Release notes</a>
								{#if apkDownloads > 0}
									<span class="muted">{apkDownloads.toLocaleString('en-US')} downloads</span>
								{/if}
							</div>
						</article>
					{:else if releaseError}
						<p class="muted">Couldn't reach the GitHub API right now.</p>
					{:else}
						<p class="muted">Checking GitHub Releases...</p>
					{/if}
				</div>
				<p class="rel-foot">
					<a href={RELEASES_URL}>See every release on GitHub</a>
				</p>
			</div>

			<div class="card open reveal">
				<h2 id="open-title">Built in the open</h2>
				<p>
					Every line of Moviebai is on GitHub under the MIT licence. Read the code, build from source,
					or open an issue.
				</p>
				<div class="btn-row">
					<a class="btn btn-sm" href={REPO_URL}>
						<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
							<path d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.34-3.37-1.34-.45-1.16-1.1-1.46-1.1-1.46-.91-.62.07-.61.07-.61 1 .07 1.53 1.03 1.53 1.03.9 1.52 2.34 1.08 2.91.83.09-.65.35-1.08.63-1.33-2.22-.25-4.55-1.11-4.55-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.02a9.6 9.6 0 0 1 5 0c1.91-1.29 2.75-1.02 2.75-1.02.55 1.38.2 2.4.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.69-4.57 4.93.36.31.68.92.68 1.86v2.75c0 .27.18.58.69.48A10 10 0 0 0 12 2Z" />
						</svg>
						Source
						{#if stars !== null}
							<span class="sub">★ {stars.toLocaleString('en-US')}</span>
						{/if}
					</a>
					<a class="btn btn-sm" href={ISSUES_URL}>Report a problem</a>
				</div>
			</div>
		</div>
	</section>

	<section class="section" id="faq" aria-labelledby="faq-title">
		<div class="wrap">
			<div class="section-head reveal">
				<h2 id="faq-title">Questions, answered.</h2>
			</div>
			<div class="faq">
				{#each FAQ_ITEMS as item (item.question)}
					<details>
						<summary>{item.question}</summary>
						<p>
							{item.answer}
							{#if item.link}
								{' '}<a href={item.link.href}>{item.link.label}</a>.
							{/if}
						</p>
					</details>
				{/each}
			</div>
		</div>
	</section>

	<section class="closing" aria-labelledby="closing-title">
		<div class="wrap">
			<h2 id="closing-title">Press play.</h2>
			<p>Free, open source, and yours to keep.</p>
			<div class="btn-row">
				<a class="btn btn-primary" href={latestApkUrl}>
					<Download size={18} strokeWidth={2.1} aria-hidden="true" />
					Download for Android
				</a>
				<a class="btn" href={REPO_URL}>
					<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
						<path d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.34-3.37-1.34-.45-1.16-1.1-1.46-1.1-1.46-.91-.62.07-.61.07-.61 1 .07 1.53 1.03 1.53 1.03.9 1.52 2.34 1.08 2.91.83.09-.65.35-1.08.63-1.33-2.22-.25-4.55-1.11-4.55-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.02a9.6 9.6 0 0 1 5 0c1.91-1.29 2.75-1.02 2.75-1.02.55 1.38.2 2.4.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.69-4.57 4.93.36.31.68.92.68 1.86v2.75c0 .27.18.58.69.48A10 10 0 0 0 12 2Z" />
					</svg>
					View on GitHub
				</a>
			</div>
		</div>
	</section>
</main>
