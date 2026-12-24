<script lang="ts">
  import MediaCard from "#lib/components/MediaCard.svelte";
  import { appStore } from "#lib/state.svelte";
  import { formatProgressSubtitle } from "#lib/storage";
  import { countdownLabel } from "#lib/upcoming";
</script>

<div class="list-page">
  <section class="block">
    <div class="head">
      <h1>MY WATCHLIST</h1>
      <span class="count">{appStore.watchlist.length} SAVED</span>
    </div>

    {#if appStore.watchlist.length === 0}
      <div class="empty-state">
        <h3>Your list is empty</h3>
        <p>Click the heart icon on any movie or TV series to keep it ready to watch.</p>
        <a href="/search" class="btn btn-primary">Explore Titles</a>
      </div>
    {:else}
      <div class="grid">
        {#each appStore.watchlist as item (`${item.mediaType}-${item.id}`)}
          <div class="card-wrap">
            <MediaCard {item} />
          </div>
        {/each}
      </div>
    {/if}
  </section>

  {#if appStore.reminders.length > 0}
    <section class="block">
      <div class="head">
        <h2>UPCOMING REMINDERS</h2>
        <span class="count">{appStore.reminders.length} SET</span>
      </div>
      <div class="grid">
        {#each appStore.reminders as reminder (`${reminder.mediaType}-${reminder.id}`)}
          <div class="card-wrap">
            <MediaCard
              item={{
                id: reminder.id,
                mediaType: reminder.mediaType,
                title: reminder.title,
                overview: "",
                posterPath: reminder.posterPath,
                backdropPath: reminder.backdropPath,
                releaseDate: reminder.releaseDate,
                voteAverage: 0,
                genreIds: [],
              }}
              subtitle={countdownLabel(reminder)}
            />
            <button
              type="button"
              class="remove-pill"
              onclick={() => appStore.removeReminder(reminder.id, reminder.mediaType)}
            >
              Remove reminder
            </button>
          </div>
        {/each}
      </div>
    </section>
  {/if}

  {#if appStore.progress.length > 0}
    <section class="block">
      <div class="head">
        <h2>CONTINUE WATCHING</h2>
      </div>
      <div class="grid">
        {#each appStore.progress as entry (`${entry.mediaType}-${entry.id}`)}
          <div class="card-wrap">
            <MediaCard
              item={{
                id: entry.id,
                mediaType: entry.mediaType,
                title: entry.title,
                overview: "",
                posterPath: entry.posterPath,
                backdropPath: entry.backdropPath,
                releaseDate: "",
                voteAverage: 0,
                genreIds: [],
              }}
              progressRatio={entry.duration > 0 ? entry.position / entry.duration : 0}
              subtitle={formatProgressSubtitle(entry)}
              href={`/watch?type=${entry.mediaType}&id=${entry.id}${
                entry.season ? `&s=${entry.season}&e=${entry.episode ?? 1}` : ""
              }`}
            />
            <button
              type="button"
              class="remove-pill"
              onclick={() => appStore.removeProgress(entry.id, entry.mediaType)}
            >
              Clear progress
            </button>
          </div>
        {/each}
      </div>
    </section>
  {/if}
</div>

<style>
  .list-page {
    padding: 1.6rem var(--rail-pad) 2.5rem;
    display: flex;
    flex-direction: column;
    gap: 2.5rem;
  }

  .head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    margin-bottom: 1rem;
  }

  h1,
  h2 {
    margin: 0;
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 0.12em;
    color: var(--text);
  }

  .count {
    font-size: 11px;
    letter-spacing: 0.12em;
    color: var(--text-muted);
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 10px;
  }

  .card-wrap {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .remove-pill {
    align-self: flex-start;
    border: 0;
    background: transparent;
    color: var(--text-muted);
    padding: 2px 0;
    font-size: 0.74rem;
    letter-spacing: 0.04em;
  }

  .remove-pill:hover {
    color: #ff6b81;
  }

  @media (max-width: 1180px) {
    .grid {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }

  @media (max-width: 880px) {
    .grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  @media (max-width: 600px) {
    .grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .remove-pill {
      min-height: 44px;
      display: inline-flex;
      align-items: center;
    }
  }
</style>
