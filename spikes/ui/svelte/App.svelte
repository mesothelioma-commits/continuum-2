<script lang="ts">
    import { who, type Story, type State } from '../shared/story-client.ts';
    let { story }: { story: Story } = $props();
    let s: State = $state(story.get());
    $effect(() => story.subscribe(v => { s = v; }));
    const blocked = $derived(s.status !== 'live' || !!s.pending || s.sending);
    function submit(e: SubmitEvent) { e.preventDefault(); story.send(); }
    function keys(e: KeyboardEvent) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); story.send(); } }
</script>

<main>
    <h1>Harbor Cafe</h1>
    <p class="status" role="status">{s.status === 'offline' ? 'Offline. Your draft is kept on this device; sending is paused.' : s.status === 'loading' ? 'Loading the story…' : ''}</p>
    <section class="log" role="log" aria-label="Story" aria-live="polite">
        {#each s.messages as m (m.id)}
            <p class="msg {m.role}" data-testid="message"><span class="who">{who(m)}</span>{m.text}</p>
        {/each}
        {#if s.pending}
            <div class="msg reply" aria-busy="true" data-testid="pending">
                <p class="provisional"><span class="who">Robin</span>{s.pending.text}</p>
                <p class="note">Writing… not saved yet</p>
            </div>
        {/if}
    </section>
    {#if s.error}<p class="alert" role="alert">{s.error}</p>{/if}
    <form onsubmit={submit}>
        <label for="turn">Your turn</label>
        <textarea id="turn" value={s.draft} oninput={e => story.setDraft(e.currentTarget.value)} onkeydown={keys} aria-describedby="turn-help"></textarea>
        <span id="turn-help" class="sr-only">Enter sends. Shift and Enter starts a new line.</span>
        <button type="submit" disabled={blocked || !s.draft.trim()}>Send</button>
    </form>
</main>
