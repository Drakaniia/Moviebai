<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { asset, resolve } from '$app/paths';
	import { Download } from '@lucide/svelte';
	import { ISSUES_URL, LATEST_RELEASE_URL, REPO_URL } from '#lib/data/site';

	let { children } = $props();
	let scrolled = $state(false);

	onMount(() => {
		const onScroll = () => {
			scrolled = window.scrollY > 8;
		};
		window.addEventListener('scroll', onScroll, { passive: true });
		onScroll();
		return () => window.removeEventListener('scroll', onScroll);
	});
</script>

<a class="skip" href="#main">Skip to content</a>

<header class="nav" class:scrolled id="nav">
	<div class="wrap nav-in">
		<a class="brand" href={resolve('/')} aria-label="Moviebai home">
			<img src={asset('img/logo.png')} alt="" width="32" height="32" />
			Moviebai
		</a>
		<nav aria-label="Main">
			<ul class="nav-links">
				<li class="opt"><a href="{resolve('/')}#sound">Features</a></li>
				<li class="opt"><a href="{resolve('/')}#screens">Screenshots</a></li>
				<li><a href="{resolve('/')}#download">Download</a></li>
				<li class="opt"><a href="{resolve('/')}#faq">FAQ</a></li>
			</ul>
		</nav>
		<a class="btn btn-primary" href={LATEST_RELEASE_URL}>
			<Download size={18} strokeWidth={2.1} aria-hidden="true" />
			Get the app
		</a>
	</div>
</header>

{@render children()}

<footer class="footer">
	<div class="wrap">
		<div class="footer-grid">
			<div>
				<a class="brand" href={resolve('/')}>
					<img src={asset('img/logo.png')} alt="" width="32" height="32" />
					Moviebai
				</a>
				<p style="margin-top:12px;max-width:34ch">
					A cross-platform movie and TV app built with Tauri 2, Svelte 5, and Rust.
				</p>
			</div>
			<div>
				<h3>App</h3>
				<ul>
					<li><a href="{resolve('/')}#sound">Features</a></li>
					<li><a href="{resolve('/')}#screens">Screenshots</a></li>
					<li><a href="{resolve('/')}#download">Download</a></li>
					<li><a href="{resolve('/')}#whats-new">What's new</a></li>
				</ul>
			</div>
			<div>
				<h3>Project</h3>
				<ul>
					<li><a href={REPO_URL}>Source code</a></li>
					<li><a href="{REPO_URL}/blob/main/LICENSE">MIT licence</a></li>
				</ul>
			</div>
			<div>
				<h3>Help</h3>
				<ul>
					<li><a href="{resolve('/')}#faq">FAQ</a></li>
					<li><a href={ISSUES_URL}>Report a problem</a></li>
					<li><a href="{REPO_URL}/releases">All releases</a></li>
				</ul>
			</div>
		</div>
		<div class="legal-row">
			<p class="legal">
				Moviebai does not host any content. Title data is provided by TMDB; Moviebai is not endorsed or certified by TMDB.
			</p>
		</div>
	</div>
</footer>
