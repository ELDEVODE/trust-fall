# Trust Fall: what is left

Updated Dec 23, 2026. Deadline: Dec 29, 21:00 WAT. The recovery plan that stood here is done; it is in this file's history, and the rule changes it proposed are in section 0 of `PRD.md`.

## Done

- Sim, seeded maps, bots and scoring, with property tests.
- The game contract and the passkey account on testnet.
- Solo matches against bots and online lobbies, both settled on-chain.
- Verify page, passkey sign-in, one Docker image.

## Before submitting

1. **Put it online.** The image serves everything on port 8080. Passkeys need HTTPS, and a passkey only works on the domain where it was made, so pick the final domain first. In Coolify: new resource from this repository, build pack Dockerfile, port 8080, health check `/healthz`, domain with HTTPS. WebSockets need no extra setting.
2. **Play with real people** on real phones. Everything so far was tested with automated browsers. Watch for: is four seconds enough to remember, do people notice they can pick a bridge with Up and Down, does Safari show the passkey prompt.
3. **Record the demo video.** A round with friends on two screens, a fall, the reveal, then the Verify page.
4. **Put the link and the video in the README**, then submit on DoraHacks.

Testnet resets wipe accounts and contracts. If one happens before judging, run `stellar contract deploy` again and update `web/src/chain/config.ts`.

## Ideas, only if time allows

- Wait for every seal to land on Stellar before drawings are opened in an online match. This closes the gap described under "Honest limits" in the README, but adds a few seconds per round.
- Emotes in the lobby and after a fall.
