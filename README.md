# Clarivate Chef

The scoring site for Clarivate Chef, Season 3. Terms are defined in [CONTEXT.md](CONTEXT.md).

| Page | Who | What |
|---|---|---|
| `/` | Viewers | Course timers, the live scoreboard with colors only, and the reveal |
| `/screen` | Projector | Same, but a course's scores stay hidden until its voting closes |
| `/judge` | Judges | Voting, by scanning a judge card |
| `/admin` | Admin | Timers, teams, judges, running the show, reset |

## Put it online (once, about 10 minutes)

1. Create a free account at [dash.cloudflare.com](https://dash.cloudflare.com).
2. Go to **Workers & Pages**, choose **Create application**, then connect **GitHub** and pick this repository.
3. Keep the name `clarivate-chef` (it must match `wrangler.jsonc`), leave the build command empty, keep the deploy command `npx wrangler deploy`, and deploy.
4. Open the new Worker, go to **Settings > Variables and Secrets**, and add a **Secret** named `ADMIN_PASSWORD` with at least 12 characters. Save and deploy. Add it here, not under the build settings.
5. Open the address Cloudflare shows you, followed by `/admin`, and sign in.

Every later push to `main` goes live automatically. Don't push during the event.

## Before the event

1. `/admin` opens on the control desk: what matters right now in the middle, and an area for each part of the event around it. Press **Teams** and set how many there are, then fill in each team's name and dishes. Colors are assigned at random, and you can change them. Every dish needs its own name before its course can open, because judges go by names. Press **Judges**, set how many there are and print their cards. Both numbers are final: only **Start over** lets you set them again.
2. Press **Timers** and check the lengths: 20 minutes for the appetizer, 45 for the main course and 30 for dessert. Press a time to change it.
3. Rehearse with the real cards and phones. Use a private window to try being a judge on the admin's computer.
4. Under **Links and reset**, press **Clear votes**. Teams, dishes and cards stay, and the timers go back to ready at the lengths you set.

A card's code disappears from the Judges page once it is used, so print the cards before rehearsing and keep the paper.

## During the event

1. Shuffle the cards and let each judge draw one.
2. Open `/screen` on the projector.
3. When cooking starts, press **Start** on the desk, or start any timer on the Timers page. You can pause a timer, change its time or add a minute while it runs. Every screen shows the timer that ends next in the big spot.
4. For each course: **Open voting**, wait for the votes, **Close voting**, all from the desk. Timers don't open or close voting, so do that yourself.
5. Optionally **Freeze** before dessert, under **The reveal**, then reveal the top three: each click shows the next place, from third to the winner.

## What blind and anonymous mean here

- Team names are not sent to judges or viewers before they are revealed, not even hidden in the page.
- Viewers, who include the teams, see only colors. Judges see only dish names, never a color, so they can't give one away by accident. Put name cards on the dishes, not colors, and keep anything colored out of view of the judges and the camera.
- If the judges' room is broadcast, keep judges' phones and cards out of the shot. Ask them not to talk about scores while voting is open: phones show each color's votes and scores live, so a spoken score can link a dish to a color.
- The app never shows anyone who cast which vote. The database does link votes to a card number, to allow one vote per dish, so whoever controls the Cloudflare account could look it up by card number, but not by person.
- Anyone who keeps a photo of a judge card can sign in as that judge.
- A judge's phone can't open the scoreboard, but nothing stops them looking at someone else's.

## Working on it

```bash
npm install
echo 'ADMIN_PASSWORD="local-testing-only"' > .dev.vars
npm run dev
```

`npm test` runs the rules and a full contest against a local copy. The contest rules are in `src/contest.js`.
