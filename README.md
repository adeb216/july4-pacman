# 🍔 Burger-Man 🎆

A star-spangled Pac-Man clone for the 4th of July. You are the hamburger.
Chomp every star in the maze, and grab a firework to turn the tables on the
four firecracker ghosts chasing you.

## Play

- **Move:** arrow keys or WASD (swipe on mobile)
- **Stars:** 10 pts · **Fireworks:** 50 pts + firecrackers become edible
- **Edible firecrackers:** 200 / 400 / 800 / 1600 pts
- Clear the maze for a fireworks show and a faster level

## Run locally

It's a zero-dependency static site — any web server works:

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

## Stack

Plain HTML + CSS + vanilla JavaScript on a `<canvas>`. No build step,
no dependencies. Deployed on Vercel.
