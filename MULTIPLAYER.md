# Multiplayer

The new game has no multiplayer yet. Phase 9 will run `src/shared` on the server, with prediction in the browser.

Online lobbies exist only in the earlier version at `/prototype.html`. A Colyseus room (`server/index.ts`) runs the race for up to eight drivers, and players join through an invite link. The address in the link must be reachable by every player, and hosting over HTTPS needs WebSocket support.
