<script lang="ts">
  import { page } from "$app/state";
  import NavbarSearchPanel from "#lib/components/NavbarSearchPanel.svelte";

  let searchOpen = $state(false);

  // Movies and TV Shows both live on /search, so match the type param too.
  function isActive(path: string): boolean {
    const [pathname, query] = path.split("?");
    if (pathname === "/") return page.url.pathname === "/";
    if (!page.url.pathname.startsWith(pathname)) return false;
    return (page.url.searchParams.get("type") ?? "") === (new URLSearchParams(query).get("type") ?? "");
  }

  const links = [
    { href: "/", label: "Home", icon: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" },
    { href: "/search?type=movie", label: "Movies", icon: "M4 5h16v14H4zM8 5v14M16 5v14M4 9h4M4 15h4M16 9h4M16 15h4" },
    { href: "/search?type=tv", label: "TV Shows", icon: "M3 6h18v12H3zM8 21h8M12 18v3" },
    { href: "/upcoming", label: "Upcoming", icon: "M3 4h18v18H3zM16 2v4M8 2v4M3 10h18" },
    { href: "/watchlist", label: "My List", icon: "M6 3h12v18l-6-4-6 4z" },
    { href: "/profile", label: "Profile", icon: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0" },
  ];
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === "Escape" && searchOpen) searchOpen = false;
  }}
/>

<nav class="tv-rail" aria-label="TV Navigation">
  <button type="button" class="tv-rail__item" aria-expanded={searchOpen} onclick={() => (searchOpen = !searchOpen)}>
    <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.8-3.8" />
    </svg>
    <span>Search</span>
  </button>
  {#each links as link (link.href)}
    <a
      href={link.href}
      class="tv-rail__item"
      class:active={isActive(link.href)}
      aria-current={isActive(link.href) ? "page" : undefined}
      onclick={() => (searchOpen = false)}
    >
      <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">
        <path d={link.icon} />
      </svg>
      <span>{link.label}</span>
    </a>
  {/each}
</nav>

<NavbarSearchPanel open={searchOpen} onClose={() => (searchOpen = false)} />

<style>
  .tv-rail {
    position: fixed;
    inset: 0 auto 0 0;
    z-index: 50;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 6px;
    width: var(--tv-rail-width);
    padding: 0 12px;
    background: linear-gradient(90deg, rgba(0, 0, 0, 0.85), transparent);
    transition: width 200ms ease, background 200ms ease;
  }

  /* Expand over the content (no reflow) only while the remote is in the rail */
  .tv-rail:focus-within {
    width: 240px;
    background: linear-gradient(90deg, rgba(0, 0, 0, 0.95) 60%, transparent);
  }

  .tv-rail__item {
    display: flex;
    align-items: center;
    gap: 18px;
    padding: 12px 14px;
    border: 0;
    border-radius: var(--radius-md, 10px);
    background: none;
    color: var(--text-muted, rgba(255, 255, 255, 0.65));
    font: inherit;
    font-size: 1.05rem;
    text-decoration: none;
    white-space: nowrap;
    overflow: hidden;
    cursor: pointer;
  }

  .tv-rail__item svg {
    flex: none;
  }

  .tv-rail__item span {
    opacity: 0;
    transition: opacity 150ms ease;
  }

  .tv-rail:focus-within .tv-rail__item span {
    opacity: 1;
  }

  .tv-rail__item.active {
    color: var(--text);
  }

  .tv-rail__item:focus {
    outline: none;
    background: var(--text);
    color: var(--bg);
  }

  @media (prefers-reduced-motion: reduce) {
    .tv-rail,
    .tv-rail__item span {
      transition: none;
    }
  }
</style>
