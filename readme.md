# Super Smash Bros. Roster Maker

Make your own Smash character select screen.

**Try it:** https://evasiveace.github.io/smash-roster-maker/

I used to put these rosters together in Photoshop and wanted an easier way to do it, so I made this.

## What you can do

- Resize the grid or add single slots
- Add characters from the tray, or drop in your own images
- Drag slots around to swap them
- Mark Echo fighters
- Give slots a solid or gradient background
- Start from a preset layout
- Save your project as a `.json` file, or export it as a PNG

Your roster also autosaves in the browser.

There's an Icon Maker too. Upload an image, position it, add a name, and download it or send it straight to the Newcomers tab.

## Running it locally

It's plain HTML, CSS and JavaScript, so there's nothing to install or build. It does need a local server, because opening `index.html` directly won't load the files:

```bash
python -m http.server 8000
```

Then go to http://localhost:8000.

If you add, remove or rename images in `static/roster/` or `static/newcomers/`, update the character list and commit the result:

```bash
node build-roster.js
```

## Disclaimer

This is an unofficial, non-commercial fan project. Super Smash Bros. and its characters belong to Nintendo. Not affiliated with or endorsed by Nintendo.